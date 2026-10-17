import { SaveEventSchema } from "@repo/shared";
import { TEMPLATE, body, handler, query, send, setup } from "../common.js";

/**
 *   GET  /api/event?version=v1                                any login: past events, newest first (admins also see drafts)
 *   GET  /api/event?event=evt1&version=v1                     any login: the event (draft or published)
 *   PUT  /api/event?event=evt1&version=v1   { options }       admin: save the draft
 *   POST /api/event?event=evt1&version=v1&action=publish      admin: lock it
 */
export default handler(["GET", "PUT", "POST"], (m) => (m === "GET" ? "login" : "admin"), async (req, res, ctx) => {
  const { verifier } = setup();
  const eventId = query(req, "event");
  const version = query(req, "version") || "v1";
  if (req.method === "GET" && !eventId) {
    return send(res, 200, { events: await verifier.listEvents(TEMPLATE, version, ctx.session?.role === "admin") });
  }
  if (req.method === "GET") return send(res, 200, await verifier.getEvent(TEMPLATE, version, eventId));
  if (req.method === "PUT") {
    const dto = SaveEventSchema.parse(await body(req));
    return send(res, 200, await verifier.saveEvent(TEMPLATE, version, eventId, dto));
  }
  if (query(req, "action") !== "publish") return send(res, 400, { message: "Use action=publish to publish the event." });
  send(res, 200, await verifier.publishEvent(TEMPLATE, version, eventId));
});
