/**
 * @sirket/kilo-models — Kilo CLI ve Kilo Code (VS Code) plugin'i.
 * Her açılışta şirket gateway'inden güncel chat modellerini çeker ve "sirket" provider'ına ekler.
 * NOT: Yalnızca default export olmalı (Kilo named export'ları legacy plugin sanar).
 */
import { createV1Plugin } from "../../core/src/opencode-v1.js"
import { APP } from "./app.js"

export default createV1Plugin(APP)
