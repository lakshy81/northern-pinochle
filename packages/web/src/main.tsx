import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { prepareSound } from "./game/device";
import { App } from "./App";
import "./styles.css";

prepareSound();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
