import express from "express";
import { fileURLToPath } from "node:url";
import { createProductionApp } from "./backend/server.js";

const app = express();
app.use(createProductionApp());
app.use(express.static(fileURLToPath(new URL("./public", import.meta.url))));

export default app;
