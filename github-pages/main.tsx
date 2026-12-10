import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { parseContextSheet } from "./context-sheet";
import { parseFollowUp } from "./follow-up";
import Home from "../app/web-page";
import "../app/web-globals.css";

const root = document.getElementById("root");

if (!root) {
  throw new Error("ScribeFlow could not find its page container.");
}

createRoot(root).render(
  <StrictMode>
    <Home parseFollowUp={parseFollowUp} parseContextSheet={parseContextSheet} />
  </StrictMode>,
);
