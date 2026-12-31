#import <Foundation/Foundation.h>
#import <UserNotifications/UserNotifications.h>
#import <objc/runtime.h>

// Unbundled cargo-run binaries must not call currentNotificationCenter.
static UNUserNotificationCenter *center(void) {
    NSBundle *bundle = NSBundle.mainBundle;
    if (![bundle.bundleIdentifier isEqualToString:@"ai.corax.desktop"] ||
        ![bundle.bundleURL.pathExtension isEqualToString:@"app"]) return nil;
    return UNUserNotificationCenter.currentNotificationCenter;
}

// Called on the blocking pool, never the UI thread.
int corax_permission(bool request) {
    @autoreleasepool {
        UNUserNotificationCenter *c = center();
        if (!c) return -1;
        dispatch_semaphore_t done = dispatch_semaphore_create(0);
        __block int result = -1;
        if (request) {
            [c requestAuthorizationWithOptions:UNAuthorizationOptionAlert completionHandler:^(BOOL ok, NSError *error) {
                result = error ? -1 : (ok ? 1 : 0);
                dispatch_semaphore_signal(done);
            }];
        } else {
            [c getNotificationSettingsWithCompletionHandler:^(UNNotificationSettings *s) {
                result = s.authorizationStatus == UNAuthorizationStatusAuthorized && s.alertSetting == UNNotificationSettingEnabled;
                dispatch_semaphore_signal(done);
            }];
        }
        if (dispatch_semaphore_wait(done, dispatch_time(DISPATCH_TIME_NOW, 90 * NSEC_PER_SEC))) return -1;
        return result;
    }
}

typedef void (*Callback)(void *);
@interface CoraxRoute : NSObject
@property void *context;
@property Callback activate;
@property Callback dispose;
@end
@implementation CoraxRoute
- (void)dealloc { _dispose(_context); }
@end

@interface CoraxCenter : NSObject <UNUserNotificationCenterDelegate>
@property(nonatomic,strong) NSMutableDictionary<NSString *, CoraxRoute *> *routes;
@end
@implementation CoraxCenter
- (void)userNotificationCenter:(UNUserNotificationCenter *)c willPresentNotification:(UNNotification *)n
         withCompletionHandler:(void (^)(UNNotificationPresentationOptions))done {
    BOOL live;
    @synchronized(self) { live = self.routes[n.request.identifier] != nil; }
    if (@available(macOS 11.0, *)) done(live ? UNNotificationPresentationOptionBanner | UNNotificationPresentationOptionList : 0);
    else {
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
        done(live ? UNNotificationPresentationOptionAlert : 0);
#pragma clang diagnostic pop
    }
}
- (void)userNotificationCenter:(UNUserNotificationCenter *)c didReceiveNotificationResponse:(UNNotificationResponse *)response
         withCompletionHandler:(void (^)(void))done {
    NSString *key = response.notification.request.identifier;
    CoraxRoute *route;
    @synchronized(self) {
        route = self.routes[key];
        [self.routes removeObjectForKey:key];
    }
    if (route && [response.actionIdentifier isEqualToString:UNNotificationDefaultActionIdentifier]) route.activate(route.context);
    done();
}
@end

static void removeOwned(UNUserNotificationCenter *c, NSString *key) {
    [c removePendingNotificationRequestsWithIdentifiers:@[key]];
    [c removeDeliveredNotificationsWithIdentifiers:@[key]];
}
bool corax_post(const char *identifier, const char *body, void *context, Callback activate, Callback dispose) {
    CoraxRoute *route = [CoraxRoute new];
    route.context = context; route.activate = activate; route.dispose = dispose;
    UNUserNotificationCenter *c = center();
    if (!c) return false;
    CoraxCenter *bridge = objc_getAssociatedObject(c, (__bridge const void *)CoraxCenter.class);
    if (!bridge) {
        if (c.delegate) return false;
        bridge = [CoraxCenter new];
        bridge.routes = [NSMutableDictionary dictionary];
        objc_setAssociatedObject(c, (__bridge const void *)CoraxCenter.class, bridge, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
        c.delegate = bridge;
    }
    NSString *key = @(identifier);
    @synchronized(bridge) { bridge.routes[key] = route; }
    UNMutableNotificationContent *content = [UNMutableNotificationContent new];
    content.title = @"Corax";
    content.body = @(body);
    UNNotificationRequest *req = [UNNotificationRequest requestWithIdentifier:key content:content trigger:nil];
    __weak UNUserNotificationCenter *weakCenter = c;
    [c addNotificationRequest:req withCompletionHandler:^(NSError *error) {
        @synchronized(bridge) {
            if (error) [bridge.routes removeObjectForKey:key];
            if (!bridge.routes[key]) removeOwned(weakCenter, key);
        }
    }];
    return true;
}
void corax_remove(const char *identifier) {
    UNUserNotificationCenter *c = center();
    CoraxCenter *bridge = objc_getAssociatedObject(c, (__bridge const void *)CoraxCenter.class);
    NSString *key = @(identifier);
    @synchronized(bridge) { [bridge.routes removeObjectForKey:key]; }
    removeOwned(c, key);
}
