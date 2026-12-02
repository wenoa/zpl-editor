import { useEffect } from "react";
import { useEmbedUnsaved } from "../lib/embed";

/** The browser's own prompt guards closing the page and reloading it while the label has unsaved changes.
 *  The application saves with the element's save(), from its own button. */
export function EmbedUnloadGuard() {
  const unsaved = useEmbedUnsaved();

  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  return null;
}
