import { enqueue } from "./jobs.js";
import { createCaptureFlows } from "./library.js";
import { domainOf, normaliseUrl, upsertSource } from "./lib/sources.js";

export interface CaptureRequest {
  urls: string[] | string;
  kind: "website" | "image";
  viewports?: Array<"desktop" | "tablet" | "mobile">;
  colorScheme?: "light" | "dark" | "both";
  allImages?: boolean;
  fidelity?: string;
  platform?: string;
  /** Website only: save the URLs, in order, as a flow with this name (one flow per viewport/scheme). */
  flowName?: string;
  flowType?: string;
  /** Website only: also cut out UI elements (buttons, cards, inputs…). Off by default. */
  uiElements?: boolean;
  /** Image imports: what videos and animated GIFs found show. Default "ui-interaction". */
  videoType?: "ui-interaction" | "upload";
}

/** Queues capture/import jobs for user-supplied URLs. */
export async function queueCaptures(body: CaptureRequest, max = 200) {
  const urls = (Array.isArray(body.urls) ? body.urls : String(body.urls).split(/\s+/))
    .map((u) => u.trim())
    .filter((u) => u && !u.startsWith("#"))
    .slice(0, max);
  if (!urls.length) throw new Error("No URLs");
  let flowIds: Record<string, string> | undefined;
  if (body.kind === "website" && body.flowName?.trim()) {
    const first = normaliseUrl(urls[0]);
    const domain = domainOf(first);
    const sourceId = await upsertSource({
      kind: "website",
      name: domain,
      url: new URL(first).origin,
      domain,
      platform: "web",
      fidelity: "real-device",
    });
    const viewports = body.viewports?.length ? body.viewports : ["desktop", "mobile"];
    const schemes = body.colorScheme === "both" ? ["light", "dark"] : [body.colorScheme === "dark" ? "dark" : "light"];
    const combos = viewports.flatMap((v) => schemes.map((s) => `${v}:${s}`));
    flowIds = await createCaptureFlows({ sourceId, name: body.flowName.trim(), type: body.flowType || null, combos });
  }
  const jobIds: string[] = [];
  for (const [position, url] of urls.entries()) {
    jobIds.push(
      body.kind === "website"
        ? await enqueue("capture_website", {
            url,
            viewports: body.viewports,
            colorScheme: body.colorScheme,
            extractComponents: body.uiElements === true,
            ...(flowIds ? { flow: { ids: flowIds, position } } : {}),
          })
        : await enqueue("import_image", {
            url,
            allImages: body.allImages,
            fidelity: body.fidelity,
            platform: body.platform,
            videoType: body.videoType === "upload" ? "upload" : "ui-interaction",
          }),
    );
  }
  return { jobIds, flowIds: flowIds ? Object.values(flowIds) : [] };
}
