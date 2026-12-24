"use client";

import { usePathname, useRouter } from "next/navigation";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent,
} from "react";

import { Button, type ButtonSize } from "@/components/ui/button";
import { PrinterIcon } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import type { LabelContent, LabelKind, LabelTemplate, PrinterProfile } from "@/lib/printing/types";

import type { PrintLabelSheet } from "./print-label-sheet";

/**
 * Printing from a record (SPEC §16: open the record → Print label → how
 * many → printer → print; PLAN D56–D59, ADR-017). The label text, price
 * and QR come from the database (label_preview, then the job's snapshot);
 * this only chooses how many, which printer and which label size, starts
 * the job (createPrintJobAction, keyed by an id minted when the sheet
 * opens) and opens its print view.
 */

/** What the sheet needs from the record page's label context (toLabelContext, ok). */
export type PrintLabelSetup = {
  content: LabelContent;
  templates: LabelTemplate[];
  profiles: PrinterProfile[];
  defaultTemplateId: string | null;
  defaultProfileId: string | null;
  /** Products and units: whether a scan shows it publicly now; null for a bike tag. */
  isPublic: boolean | null;
};

/** The deep link's preset (resolvePrintPreset): opens the sheet once with these. */
export type PrintLabelPreset = {
  requestedQuantity: number;
  reprintOfId: string | null;
  profileId: string | null;
  templateId: string | null;
  reprintPrice: string | null;
  orderId: string | null;
};

const noSubscribe = () => () => {};

type SheetComponent = typeof PrintLabelSheet;

/** The sheet once a button has loaded it, for every button after that. */
let loadedSheet: SheetComponent | null = null;

/**
 * The sheet and what it draws the label with (the QR encoder and the
 * layout, about 20 KB compressed) load when it is first wanted, not with
 * every product, unit and bike page. A plain import(), not next/dynamic:
 * that keeps a failed download for as long as the tab is open, so the
 * button would never work again.
 */
async function loadSheet(): Promise<SheetComponent> {
  loadedSheet = (await import("./print-label-sheet")).PrintLabelSheet;
  return loadedSheet;
}

/** Starts the download while the finger is still down. The tap reports a failure. */
function preloadSheet() {
  if (!loadedSheet) loadSheet().catch(() => {});
}

const LOAD_FAILED = "print-label-load";

/**
 * "Print label" (outline). Disabled, with the reason beneath it,
 * when the record cannot get a label now (`unavailable`). With `preset`
 * (the page's `?print=1&qty=…&reprint=…`) the sheet opens once by itself;
 * closing it drops those parameters from the address, and printing from
 * it replaces that address with the print view (Back does not reopen it).
 * The button is busy while the sheet downloads; when that fails a toast
 * says so and the next tap downloads it again.
 */
export function PrintLabelButton({
  kind,
  entityId,
  shortId,
  setup,
  unavailable,
  preset = null,
  size = "md",
}: {
  kind: LabelKind;
  entityId: string;
  shortId: string;
  setup: PrintLabelSetup | null;
  /** Why printing is unavailable (toLabelContext's message) when `setup` is null. */
  unavailable?: string | null;
  preset?: PrintLabelPreset | null;
  size?: ButtonSize;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const describedBy = useId();
  // The preset opens the sheet after hydration (the sheet is a portal,
  // never part of the server HTML), and only once.
  const mounted = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
  const [manual, setManual] = useState(false);
  const [presetDone, setPresetDone] = useState(false);
  const auto = mounted && setup !== null && preset !== null && !presetDone;
  const wanted = manual || auto;

  const { toast, dismiss } = useToast();
  const [Sheet, setSheet] = useState<SheetComponent | null>(() => loadedSheet);
  const [failed, setFailed] = useState(false);
  const loading = wanted && Sheet === null && !failed;
  const open = wanted && Sheet !== null;
  useEffect(() => {
    if (!loading) return;
    let here = true;
    loadSheet().then(
      (sheet) => here && setSheet(() => sheet),
      () => {
        if (!here) return;
        setFailed(true);
        toast({
          key: LOAD_FAILED,
          tone: "error",
          title: "Couldn't load the print sheet",
          description:
            "Check the connection and press Print label again. If it keeps happening, reload the page.",
        });
      },
    );
    return () => {
      here = false;
    };
  }, [loading, toast]);

  // The busy button is disabled and so loses focus. It has it again when the
  // download ends: before the sheet opens, which gives focus back to what
  // had it then, and after a failure, for the press that tries again.
  const buttonRef = useRef<HTMLButtonElement>(null);
  const hadFocus = useRef(false);
  useLayoutEffect(() => {
    if (!loading && hadFocus.current && document.activeElement === document.body) {
      buttonRef.current?.focus({ preventScroll: true });
    }
  }, [loading]);

  const openSheet = (e: MouseEvent<HTMLButtonElement>) => {
    hadFocus.current = document.activeElement === e.currentTarget;
    dismiss(LOAD_FAILED);
    setFailed(false);
    setSheet(() => loadedSheet);
    setManual(true);
  };

  const close = () => {
    setManual(false);
    if (auto) {
      setPresetDone(true);
      router.replace(pathname, { scroll: false });
    }
  };

  if (setup === null) {
    return (
      <div className="flex max-w-xs flex-col gap-1">
        <div>
          <Button
            variant="outline"
            size={size}
            icon={<PrinterIcon className="size-5" />}
            disabled
            aria-describedby={unavailable ? describedBy : undefined}
          >
            Print label
          </Button>
        </div>
        {unavailable ? (
          <p id={describedBy} className="text-sm text-dust-700">
            {unavailable}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <>
      <Button
        ref={buttonRef}
        variant="outline"
        size={size}
        icon={<PrinterIcon className="size-5" />}
        pending={loading}
        onPointerDown={preloadSheet}
        onFocus={preloadSheet}
        onClick={openSheet}
      >
        Print label
      </Button>
      {open ? (
        <Sheet
          kind={kind}
          entityId={entityId}
          shortId={shortId}
          setup={setup}
          preset={auto ? preset : null}
          onClose={close}
        />
      ) : null}
    </>
  );
}
