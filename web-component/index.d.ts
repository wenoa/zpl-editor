/** Registers <zplab-editor> when imported. */

export interface ZplabVariable {
  name: string;
  defaultValue?: string;
}

/** The label's size in millimetres. */
export interface ZplabSize {
  widthMm: number;
  heightMm: number;
}

/** What a save hands the application. */
export interface ZplabLabel {
  /** Prints at the label's size and density. Each variable is a {{name}} token inside a field that
   *  escapes its bytes with ^FH_: give it back as `zpl` to reopen the label. */
  zpl: string;
}

export interface ZplabError {
  code: "zpl" | "size" | "dpi" | "variables";
  message: string;
}

/** The editor's own events. Not an extension of HTMLElementEventMap, whose `error` is an ErrorEvent. */
export interface ZplabEditorEventMap {
  error: CustomEvent<ZplabError>;
  /** The label started or stopped having unsaved changes. */
  unsavedchange: CustomEvent<{ unsaved: boolean }>;
}

export interface ZplabEditorElement extends HTMLElement {
  /** The label's ZPL as a save handed it over, "" for a new label. */
  zpl: string;
  /** Required: without a valid size the label does not open. It can change while the label is open. */
  size: ZplabSize | null | undefined;
  /**
   * Required: the printer's density in dpi, a whole number above zero. The label is designed at this
   * density, which the user cannot change. 152, 203, 300 and 600 are Zebra's 6, 8, 12 and 24 dots/mm;
   * any other density is dpi / 25.4 dots/mm.
   */
  dpi: number | null | undefined;
  /** The variables the application fills by name. */
  variables: readonly ZplabVariable[] | null | undefined;
  theme: "light" | "dark" | null | undefined;
  /** Stores the label. The save counts once the result resolves, and the editor waits for it
   *  as long as it takes: the application may ask the user something before storing. */
  saveHandler: ((label: ZplabLabel) => unknown) | null | undefined;
  /** True while the open label differs from the last stored one. */
  readonly unsaved: boolean;
  /** The application's own button saves: hands the label to saveHandler, even unchanged. Resolves once
   *  it stored the label and rejects with its reason, an Error, for the application to tell the user.
   *  The editor has no save button nor notice of its own. */
  save(): Promise<void>;
  addEventListener<K extends keyof ZplabEditorEventMap>(type: K, listener: (this: ZplabEditorElement, event: ZplabEditorEventMap[K]) => unknown, options?: boolean | AddEventListenerOptions): void;
  addEventListener<K extends keyof HTMLElementEventMap>(type: K, listener: (this: HTMLElement, event: HTMLElementEventMap[K]) => unknown, options?: boolean | AddEventListenerOptions): void;
  addEventListener(type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions): void;
}

declare global {
  interface HTMLElementTagNameMap {
    "zplab-editor": ZplabEditorElement;
  }
}
