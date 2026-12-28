// Loaded by the test-only WebView after the pinned distribution. Return only
// dimensions or a bounded failure category, never the SVG or source text.
window.inspectDiagram = async function ({ body, view, spec }) {
  let stage = "init";
  const check = (ok, name) => {
    if (!ok) throw new Error(name);
  };
  const same = (actual, expected, name) =>
    check(JSON.stringify(actual) === JSON.stringify(expected), name);
  try {
    let violation = false;
    document.addEventListener("securitypolicyviolation", () => {
      violation = true;
    });
    window.mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      htmlLabels: false,
      flowchart: { htmlLabels: false },
      sequence: { mirrorActors: false },
    });
    stage = "render";
    const { svg } = await window.mermaid.render("reopened", body);
    stage = "parse";
    const root = new DOMParser().parseFromString(
      svg,
      "image/svg+xml",
    ).documentElement;
    check(
      root.localName === "svg" &&
        !root.querySelector("script,image,a,iframe,foreignObject,object,embed"),
      "unsafe_svg",
    );
    for (const el of [root, ...root.querySelectorAll("*")])
      for (const attr of el.attributes) {
        check(
          !/^on/i.test(attr.name) &&
            !(attr.localName === "href" && !attr.value.startsWith("#")),
          "active_attribute",
        );
      }
    document.body.replaceChildren(document.importNode(root, true));
    const diagram = document.body.firstElementChild;
    const { width, height } = diagram.viewBox.baseVal;
    check(width > 0 && height > 0 && width < 10000 && height < 10000, "bounds");
    const all = (selector) => [...diagram.querySelectorAll(selector)];
    function text(el) {
      const box = el.getBBox();
      check(
        box.width > 0 &&
          box.height > 0 &&
          getComputedStyle(el).visibility === "visible",
        "hidden_label",
      );
      return el.textContent.trim().replace(/\s+/g, " ");
    }
    stage = "structure";
    if (view === "sequence") {
      // Mermaid inserts lifelines in reverse DOM order. Compare the visible
      // left-to-right lanes with the expected participant numbers.
      const center = (el) => {
        const box = el.getBoundingClientRect();
        return box.left + box.width / 2;
      };
      const titles = all("text.actor").sort((a, b) => center(a) - center(b));
      same(titles.map(text), spec.lanes, "actors");
      same(all("text.messageText").map(text), spec.nodes, "messages");
      const arrows = all(".messageLine0,.messageLine1");
      check(arrows.length === spec.messages.length, "arrows");
      const lifelines = all(".actor-line").sort(
        (a, b) => center(a) - center(b),
      );
      const actors = lifelines.map((el) => Number(el.getAttribute("x1")));
      check(
        lifelines.every(
          (el, i) => Math.abs(center(el) - center(titles[i])) < 2,
        ),
        "lane_titles",
      );
      check(
        actors.length === spec.lanes.length &&
          new Set(actors).size === actors.length,
        "lifelines",
      );
      const closest = (x) =>
        actors.reduce(
          (best, v, i) =>
            Math.abs(x - v) < Math.abs(x - actors[best]) ? i : best,
          0,
        );
      same(
        arrows.map((el) => {
          check(
            el.getTotalLength() > 0 && el.hasAttribute("marker-end"),
            "arrowhead",
          );
          const from = closest(el.getPointAtLength(0).x),
            to = closest(el.getPointAtLength(el.getTotalLength()).x);
          return (
            "P" +
            from +
            (el.classList.contains("messageLine1") ? "-->>" : "->>") +
            "P" +
            to
          );
        }),
        spec.messages,
        "direction",
      );
    } else {
      const nodes = all("g.node");
      same(
        nodes.map((el) => text(el.querySelector(".label"))).sort(),
        [...spec.nodes].sort(),
        "nodes",
      );
      const labels = all("g.edgeLabel");
      const paths = all("path.flowchart-link");
      check(
        paths.length === spec.edges.length && labels.length === paths.length,
        "edges",
      );
      same(
        paths
          .map((el) => {
            const match = /^L_(N\d+)_(N\d+)_\d+$/.exec(el.id);
            check(
              match && el.hasAttribute("marker-end") && el.getTotalLength() > 0,
              "flow_arrow",
            );
            const label = labels.find(
              (l) =>
                l.querySelector("[data-id]")?.getAttribute("data-id") === el.id,
            );
            check(label, "edge_identity");
            return match[1] + " -->|" + text(label) + "| " + match[2];
          })
          .sort(),
        [...spec.edges].sort(),
        "edge_labels",
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 30));
    check(
      !violation && !performance.getEntriesByType("resource").length,
      "external_resource",
    );
    document.title = "pass " + Math.ceil(width) + " " + Math.ceil(height);
  } catch (error) {
    document.title =
      "fail " +
      stage +
      (stage === "structure" && /^[a-z_]+$/.test(error.message)
        ? " " + error.message
        : "");
  }
};
