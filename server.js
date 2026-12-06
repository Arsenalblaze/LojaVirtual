import express from "express";
import { createProductionApp } from "./backend/server.js";

const app = express();
app.use(createProductionApp());

export default app;
