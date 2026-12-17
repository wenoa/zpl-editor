// @vitest-environment jsdom
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DndContext } from "@dnd-kit/core";
import { getEntry } from "@zplab/core/registry";
import type { LabelObject } from "@zplab/core/types/Group";
import {
  openLabel,
  requireVariables,
  resizeLabel,
  saveLabel,
  selectEmbedUnsaved,
  setSaveHandler,
  showsZpl,
  useEmbedSession,
  watchUnsaved,
  type EmbedLabel,
  type LabelSize,
} from "./embed";
import { isEditableTarget } from "./dom";
import { useLabelStore } from "../store/labelStore";
import { RightSidebar } from "../components/RightSidebar/RightSidebar";
import { addableGroupsFor } from "../components/Palette/paletteGroups";
import { ObjectPalette } from "../components/Palette/ObjectPalette";
import type { LabelCanvasHandle } from "../components/Canvas/LabelCanvas";

// The store reads both as it loads: built as <zplab-editor>, next to a session this origin keeps.
const STANDALONE_SESSION = vi.hoisted(() => {
  vi.stubEnv("MODE", "element");
  const session = JSON.stringify({ state: { label: { widthMm: 33, heightMm: 22, dpmm: 8 } }, version: 19 });
  localStorage.setItem("zpl-designer-session", session);
  return session;
});

const SIZE: LabelSize = { widthMm: 60, heightMm: 40 };
const DPI = 203;

/** A label a save handed over: 50 × 30 mm at 203 dpi, its customer as a token. */
const SAVED = "^XA\n^PW400\n^LL240\n^CI28\n^FO10,15^A0N,30,0^FH_^FDCliente: {{customer:FD}}^FS\n^XZ";

const store = () => useLabelStore.getState();

const text = (content: string) =>
  ({
    id: "t1",
    type: "text",
    x: 10,
    y: 60,
    rotation: 0,
    props: { ...(getEntry("text")?.defaultProps as object), content },
  }) as unknown as LabelObject;

const addText = (content: string) =>
  act(() => useLabelStore.setState((s) => ({ pages: [{ ...s.pages[0], objects: [...(s.pages[0]?.objects ?? []), text(content)] }] })));

const unsaved = () => selectEmbedUnsaved(store());

/** A save the application has not answered yet. */
interface Pending {
  label: EmbedLabel;
  store: () => void;
  fail: (error: unknown) => void;
}

let pending: Pending[];

/** The nth save the application received. */
const received = (n: number) => {
  const save = pending[n];
  if (save === undefined) throw new Error(`no save #${n}`);
  return save;
};

/** Lets the save's result reach the editor. */
const settled = () => act(() => Promise.resolve());

beforeEach(() => {
  pending = [];
  setSaveHandler(
    (label) =>
      new Promise<void>((resolve, reject) => {
        pending.push({ label, store: resolve, fail: reject });
      }),
  );
});

afterEach(() => {
  cleanup();
  setSaveHandler(undefined);
});

describe("the application opens a label", () => {
  it("opens the ZPL it gives at the size and density it gives, each token as its variable", () => {
    expect(openLabel(SAVED, [], SIZE, DPI)).toBeUndefined();

    expect(store().label).toMatchObject({ widthMm: 60, heightMm: 40, dpmm: 8 });
    expect(store().pages[0]?.objects).toEqual([expect.objectContaining({ props: expect.objectContaining({ content: "Cliente: «customer»" }) })]);
    expect(store().variables.map(({ name }) => name)).toEqual(["customer"]);
    expect(useEmbedSession.getState().phase).toBe("editing");
  });

  it("starts a new label at the size and density it gives from an empty ZPL", () => {
    openLabel(SAVED, [], SIZE, DPI);

    openLabel("", [], SIZE, 300);

    expect(store().pages.flatMap(({ objects }) => objects)).toEqual([]);
    expect(store().variables).toEqual([]);
    expect(store().label).toMatchObject({ widthMm: 60, heightMm: 40, dpmm: 12 });
  });

  it("opens at any whole density the printer has, and hands the label back at it", async () => {
    expect(openLabel(SAVED, [], SIZE, 250)).toBeUndefined();

    saveLabel();
    await settled();

    const { zpl } = received(0).label;
    expect(zpl).toBe("^XA\n^PW591\n^LL394\n^CI28\n^FO10,15^A0N,30,0^FH_^FDCliente: {{customer:FD}}^FS\n^XZ");
    openLabel(zpl, [], SIZE, 250);
    expect(showsZpl(zpl)).toBe(true);
  });

  it("gives a token the application's default", () => {
    openLabel(SAVED, [{ name: "customer", defaultValue: "ACME" }, { name: "lot", defaultValue: "«L-1»" }], SIZE, DPI);

    expect(store().variables).toEqual([
      expect.objectContaining({ name: "customer", defaultValue: "ACME" }),
      expect.objectContaining({ name: "lot", defaultValue: "L-1" }),
    ]);
    expect(useLabelStore.temporal.getState().pastStates).toHaveLength(0);
  });

  it("adds the variables it requires later to the open label", () => {
    openLabel(SAVED, [], SIZE, DPI);

    requireVariables([{ name: "lot" }]);

    expect(store().variables.map(({ name }) => name)).toEqual(["customer", "lot"]);
  });

  it.each([
    ["zpl", undefined, SIZE, DPI, []],
    ["zpl", "no es ZPL", SIZE, DPI, []],
    ["size", SAVED, undefined, DPI, []],
    ["size", SAVED, { widthMm: 0, heightMm: 40 }, DPI, []],
    ["size", SAVED, { widthMm: Number.NaN, heightMm: 40 }, DPI, []],
    ["dpi", SAVED, SIZE, undefined, []],
    ["dpi", SAVED, SIZE, 0, []],
    ["dpi", SAVED, SIZE, -203, []],
    ["dpi", SAVED, SIZE, 250.5, []],
    ["dpi", SAVED, SIZE, Number.NaN, []],
    ["dpi", SAVED, SIZE, Number.POSITIVE_INFINITY, []],
    ["variables", SAVED, SIZE, DPI, [{ name: "a«b" }]],
    ["variables", SAVED, SIZE, DPI, [{ name: "código cliente" }]],
    ["variables", SAVED, SIZE, DPI, [{ name: "a}b" }]],
  ])("refuses to open with an invalid %s, so nothing is saved over the application's label (%#)", (code, zpl, size, dpi, variables) => {
    expect(openLabel(zpl, variables, size, dpi)).toMatchObject({ code });

    expect(useEmbedSession.getState()).toEqual({ phase: "refused" });
  });
});

describe("the application resizes the open label", () => {
  beforeEach(() => {
    openLabel(SAVED, [], SIZE, DPI);
  });

  it("to the size it gives, which the user cannot undo and need not save", () => {
    expect(resizeLabel({ widthMm: 80, heightMm: 30 })).toBeUndefined();

    expect(store().label).toMatchObject({ widthMm: 80, heightMm: 30 });
    expect(useLabelStore.temporal.getState().pastStates).toHaveLength(0);
    expect(unsaved()).toBe(false);
  });

  it("keeps the label as it is when the size is not valid", () => {
    expect(resizeLabel({ widthMm: 0, heightMm: 30 })).toMatchObject({ code: "size" });

    expect(store().label).toMatchObject({ widthMm: 60, heightMm: 40 });
  });
});

describe("the user saves", () => {
  beforeEach(() => {
    openLabel(SAVED, [{ name: "customer", defaultValue: "ACME" }, { name: "lot" }], SIZE, DPI);
  });

  it("has unsaved changes only once the label changes", () => {
    expect(unsaved()).toBe(false);

    addText("«lot»");

    expect(unsaved()).toBe(true);
  });

  it("tells the application each time the label starts or stops having unsaved changes", async () => {
    const told: boolean[] = [];
    const stop = watchUnsaved((now) => told.push(now));

    addText("«lot»");
    const saving = saveLabel();
    await settled();
    received(0).store();
    await saving;
    stop();

    expect(told).toEqual([true, false]);
  });

  it("hands the application an unchanged label too, when the application saves it", async () => {
    const saving = saveLabel();
    await settled();
    received(0).store();

    await expect(saving).resolves.toBeUndefined();
    expect(pending).toHaveLength(1);
  });

  describe("a changed label", () => {
    beforeEach(() => addText("Lote «lot»"));

    it("hands the application the ZPL at the size and density, each variable as a token", async () => {
      saveLabel();
      await settled();

      expect(pending).toHaveLength(1);
      expect(received(0).label).toEqual({
        zpl: "^XA\n^PW480\n^LL320\n^CI28\n^FO10,15^A0N,30,0^FH_^FDCliente: {{customer:FD}}^FS\n^FO10,65^A0N,30,0^FH_^FDLote {{lot:FD}}^FS\n^XZ",
      });
    });

    it("opens what it handed over as the same label", async () => {
      saveLabel();
      await settled();
      const { zpl } = received(0).label;

      openLabel(zpl, [], SIZE, DPI);

      expect(showsZpl(zpl)).toBe(true);
    });

    it("counts the label as delivered once the application stored it", async () => {
      saveLabel();
      await settled();
      received(0).store();
      await settled();

      expect(useEmbedSession.getState().phase).toBe("editing");
      expect(unsaved()).toBe(false);
    });

    it("keeps the changes pending and answers with the application's reason when it could not store it", async () => {
      const saving = saveLabel();
      await settled();
      received(0).fail(new Error("backend down"));

      await expect(saving).rejects.toThrow("backend down");
      expect(useEmbedSession.getState().phase).toBe("editing");
      expect(unsaved()).toBe(true);
    });

    it("lets a late result of an earlier save change nothing", async () => {
      saveLabel();
      addText("otro");
      saveLabel();
      await settled();

      received(0).store();
      await settled();

      expect(useEmbedSession.getState().phase).toBe("saving");
    });
  });
});

describe("an embedded editor", () => {
  const sidebar = () => render(<RightSidebar canvasRef={createRef<LabelCanvasHandle>()} />);

  beforeEach(() => {
    openLabel("", [{ name: "customer", defaultValue: "ACME" }], SIZE, DPI);
    act(() => useLabelStore.setState({ selectedIds: [], sidebarTab: "properties" }));
  });

  it("offers the Properties and Variables tabs only", () => {
    sidebar();

    expect(screen.getAllByRole("tab").map((tab) => tab.getAttribute("aria-label"))).toEqual([
      store().translations.layers.propertiesTab,
      store().translations.layers.variablesTab,
    ]);
  });

  it("offers no serial counter", () => {
    const ids = addableGroupsFor(store().translations).flatMap(({ entries }) => entries.map(({ id }) => id));

    expect(ids).toContain("text");
    expect(ids).not.toContain("text-serial");
  });

  it("shows the label's size and density, which only the application changes", () => {
    const { container } = sidebar();

    expect(screen.getByText(store().translations.label.formatSection)).toBeTruthy();
    expect(screen.getByText("60 × 40 mm")).toBeTruthy();
    expect(screen.getByText("203 dpi")).toBeTruthy();
    expect(container.querySelectorAll("[role=tabpanel] input, [role=tabpanel] select, [role=tabpanel] button")).toHaveLength(0);
  });

  it("shows a density no Zebra head has as the application gave it", () => {
    openLabel("", [], SIZE, 250);

    sidebar();

    expect(screen.getByText("250 dpi")).toBeTruthy();
  });

  it("offers no favorites", () => {
    act(() => useLabelStore.setState({ paletteView: "favorites" }));
    render(
      <DndContext>
        <ObjectPalette />
      </DndContext>,
    );
    const { palette } = store().translations;

    const favorites = [palette.pinToFavorites, palette.unpinFromFavorites];

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "QR" } });
    expect(favorites.flatMap((name) => screen.queryAllByRole("button", { name }))).toHaveLength(0);
    fireEvent.contextMenu(screen.getByText("QR Code"));
    expect(favorites.flatMap((name) => screen.queryAllByText(name))).toHaveLength(0);
    expect(screen.getByText(palette.addToLabel)).toBeTruthy();

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
    expect(screen.getAllByText("Code 128").length).toBeGreaterThan(0);
  });

  it("keeps the application's variables as they are named, and adds none", () => {
    act(() => useLabelStore.setState({ sidebarTab: "variables" }));

    sidebar();

    expect(screen.getByRole("textbox", { name: store().translations.variables.nameLabel }).hasAttribute("disabled")).toBe(true);
    expect(screen.queryByRole("button", { name: store().translations.variables.add })).toBeNull();
  });

  it("offers no options for an object: no comment, lock or leaving it out of the ZPL", () => {
    addText("Hola");
    act(() => useLabelStore.setState({ selectedIds: ["t1"] }));

    sidebar();

    expect(screen.getByText(store().translations.properties.typographySection)).toBeTruthy();
    expect(screen.queryByText(store().translations.properties.optionsSection)).toBeNull();
  });

  it("prints every text in the printer's default font, with no font, path or direction to choose", () => {
    addText("Hola");
    act(() => useLabelStore.setState({ selectedIds: ["t1"] }));

    sidebar();

    expect(screen.getByText(store().translations.properties.typographySection)).toBeTruthy();
    expect(screen.queryByText(store().translations.registry.text.printerFont)).toBeNull();
    expect(screen.queryByText(store().translations.registry.text.fontAdvanced, { exact: false })).toBeNull();
  });

  it("offers Code 128 and QR as its only barcodes", () => {
    const barcodes = addableGroupsFor(store().translations)
      .filter(({ key }) => key !== "text" && key !== "shape")
      .flatMap(({ entries }) => entries.map(({ id }) => id));

    expect(barcodes).toEqual(["code128", "qrcode"]);
  });

  it("neither restores nor overwrites the session this origin keeps", () => {
    expect(store().label.widthMm).not.toBe(33);

    store().setLabelConfig({ widthMm: 70 });

    expect(localStorage.getItem("zpl-designer-session")).toBe(STANDALONE_SESSION);
  });

  it("knows a key typed in a field inside a shadow root is typing", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const field = document.createElement("input");
    host.attachShadow({ mode: "open" }).append(field);
    field.focus();

    expect(isEditableTarget(host)).toBe(true);
    host.remove();
  });
});
