// Starts the page.
import { createRoot } from "react-dom/client";
import { App } from "./app.tsx";
import { LookProvider } from "./look.tsx";
import "@fontsource-variable/atkinson-hyperlegible-next";
import "@fontsource-variable/shantell-sans";
import "./theme.css";
import "./style.css";

createRoot(document.getElementById("root")!).render(
  <LookProvider>
    <App />
  </LookProvider>,
);
