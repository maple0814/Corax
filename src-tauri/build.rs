fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/notices/center.m");
        cc::Build::new()
            .file("src/notices/center.m")
            .flag("-fobjc-arc")
            .flag("-fblocks")
            .compile("corax_center");
        println!("cargo:rustc-link-lib=framework=UserNotifications");
        println!("cargo:rustc-link-lib=framework=Foundation");
    }
    tauri_build::build()
}
