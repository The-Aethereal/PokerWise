import "@fontsource/young-serif";
import "@fontsource-variable/instrument-sans";
import "./styles/tokens.css";
import "./styles/app.css";
import "./styles/game.css";
import "./styles/ledger.css";
import "./styles/learn.css";
import "./styles/extras.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
