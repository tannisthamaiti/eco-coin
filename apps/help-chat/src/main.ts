import { serve } from "@hono/node-server";
import { config } from "./config";
import { createApp } from "./server";
import { loadHelpPages } from "./tools/help-pages";

serve({ fetch: createApp().fetch, port: config.port, hostname: "127.0.0.1" }, (i) =>
  console.log(`help-chat on 127.0.0.1:${i.port}, model ${config.model}, ${loadHelpPages().length} help pages, llm key ${config.cerebrasKey ? "present" : "MISSING"}`));
