const maximumSourceLength = 8192;
const maximumSourceLines = 256;
const maximumSvgLength = 512_000;
const maximumDiagramDimension = 10_000;

export type ChatDiagramResult =
  | { kind: "rendered"; sourceUrl: string; width: number }
  | { kind: "tooLarge" }
  | { kind: "rejected" }
  | { kind: "unavailable" };

export function chatMermaidSourceIssue(
  source: string,
): "tooLarge" | "rejected" | undefined {
  if (
    source.length > maximumSourceLength ||
    source.split(/\r\n?|\n/).length > maximumSourceLines
  )
    return "tooLarge";
  // Do not let diagram text provide Mermaid's own configuration or actions.
  if (!source.trim() || /%%\s*\{|^\s*---\s*$|(?:^|;)\s*click\s+/im.test(source))
    return "rejected";
}

// Keep the other diagram families' own palettes and sizing.
const flowchartStyle = {
  theme: "base",
  themeVariables: {
    primaryColor: "#e6ecf3",
    primaryBorderColor: "#b6b4bc",
    primaryTextColor: "#251827",
    lineColor: "#716c77",
    fontSize: "16px",
    mainBkg: "#e6ecf3",
    nodeBorder: "#b6b4bc",
    textColor: "#251827",
    nodeTextColor: "#251827",
  },
  flowchart: {
    wrappingWidth: 260,
    minNodeWidth: 80,
    padding: 16,
    rankSpacing: 52,
  },
} as const;

export async function renderChatMermaid(
  source: string,
  id: string,
): Promise<ChatDiagramResult> {
  const issue = chatMermaidSourceIssue(source);
  if (issue) return { kind: issue };
  try {
    const { default: mermaid } = await import("mermaid");
    const { svg } = await mermaid.render(id, source, {
      config: {
        ...(/^\s*(?:%%[^\n]*\n\s*)*(?:graph|flowchart)\b/i.test(source)
          ? flowchartStyle
          : {}),
        securityLevel: "stricter",
        imageLabels: false,
        limits: {
          maxSourceLength: maximumSourceLength,
          maxEdges: 200,
          maxNodes: 200,
          maxDepth: 20,
          maxOutputLength: maximumSvgLength,
        },
      },
    });
    const width = validatedSvgWidth(svg);
    if (!width) return { kind: "rejected" };
    return {
      kind: "rendered",
      width,
      sourceUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
    };
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "LIMIT")
      return { kind: "tooLarge" };
    return { kind: "unavailable" };
  }
}

export function validatedSvgWidth(svg: string): number | undefined {
  if (!svg || svg.length > maximumSvgLength || typeof DOMParser === "undefined")
    return undefined;

  const document = new DOMParser().parseFromString(svg, "image/svg+xml");
  if (document.querySelector("parsererror")) return undefined;
  const root = document.documentElement;
  if (
    root.localName !== "svg" ||
    root.namespaceURI !== "http://www.w3.org/2000/svg"
  )
    return undefined;

  const dimensions = root
    .getAttribute("viewBox")
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  if (
    !dimensions ||
    dimensions.length !== 4 ||
    dimensions.some((dimension) => !Number.isFinite(dimension)) ||
    dimensions[2] <= 0 ||
    dimensions[3] <= 0 ||
    dimensions[2] > maximumDiagramDimension ||
    dimensions[3] > maximumDiagramDimension
  )
    return undefined;

  const forbiddenTags = new Set([
    "a",
    "animate",
    "animatemotion",
    "animatetransform",
    "set",
    "audio",
    "embed",
    "feimage",
    "foreignobject",
    "iframe",
    "object",
    "script",
    "video",
  ]);
  for (const element of [root, ...root.querySelectorAll("*")]) {
    const elementName = element.localName.toLowerCase();
    if (forbiddenTags.has(elementName)) return undefined;
    if (
      elementName === "image" &&
      [...element.attributes].some(
        (attribute) =>
          (attribute.name.toLowerCase() === "href" ||
            attribute.name.toLowerCase().endsWith(":href")) &&
          !isSafeInlineRaster(attribute.value),
      )
    )
      return undefined;
    if (
      element.localName.toLowerCase() === "style" &&
      !isSafeSvgCss(element.textContent ?? "")
    )
      return undefined;
    for (const attribute of element.attributes) {
      const name = attribute.name.toLowerCase();
      if (name.startsWith("on")) return undefined;
      if (
        (name === "href" || name.endsWith(":href")) &&
        !attribute.value.trim().startsWith("#") &&
        !(elementName === "image" && isSafeInlineRaster(attribute.value))
      )
        return undefined;
      if (
        (name === "style" || /url\s*\(/i.test(attribute.value)) &&
        !isSafeSvgCss(attribute.value)
      )
        return undefined;
      if (name === "src" || name === "srcset") return undefined;
    }
  }
  return Math.ceil(dimensions[2]);
}

function isSafeInlineRaster(value: string): boolean {
  return /^data:image\/(?:png|jpeg|gif|webp);base64,[a-z\d+/]+={0,2}$/i.test(
    value,
  );
}

function isSafeSvgCss(value: string): boolean {
  const withoutFragmentUrls = value.replace(
    /url\(\s*(["']?)#[a-z\d_.:-]+\1\s*\)/gi,
    "",
  );
  return !/(?:@import|expression\s*\(|javascript\s*:|url\s*\()/i.test(
    withoutFragmentUrls,
  );
}
