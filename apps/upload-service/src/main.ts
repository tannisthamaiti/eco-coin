import { server } from "./server.js";

const PORT = Number(process.env.PORT ?? 3011);
server.listen(PORT, "127.0.0.1", () => console.log(`upload service on 127.0.0.1:${PORT}`));
