"use client";

import { useEffect, useState } from "react";
import {
  ANKI_SAVE_DECK_EVENT,
  loadAnkiDeckNames,
  readAnkiSaveDeck,
  readCachedAnkiDeckNames,
  writeAnkiSaveDeck,
} from "@/lib/anki-save-deck";

type Props = {
  className?: string;
  compact?: boolean;
};

export function AnkiSaveDeckPicker({ className, compact = false }: Props) {
  const [selected, setSelected] = useState(readAnkiSaveDeck);
  const [decks, setDecks] = useState<string[]>(readCachedAnkiDeckNames);

  useEffect(() => {
    const sync = () => {
      setSelected(readAnkiSaveDeck());
      setDecks(readCachedAnkiDeckNames());
    };
    sync();
    void loadAnkiDeckNames().then((names) => {
      setDecks(names);
      setSelected(readAnkiSaveDeck());
    });
    window.addEventListener(ANKI_SAVE_DECK_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(ANKI_SAVE_DECK_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  return (
    <div className={className} data-testid="anki-save-deck-picker">
      <p
        className={`font-semibold text-paper ${
          compact ? "text-[11px]" : "text-sm"
        }`}
      >
        Saving to Anki deck:{" "}
        <span className="text-citrus" data-testid="anki-save-deck-name">
          {selected}
        </span>
      </p>
      <div className="mt-1.5 flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
        {decks.map((name) => (
          <button
            key={name}
            type="button"
            onClick={() => {
              setSelected(writeAnkiSaveDeck(name));
            }}
            className={`rounded-full border px-2 py-1 text-[11px] transition ${
              selected === name
                ? "border-citrus bg-citrus/15 text-citrus"
                : "border-[var(--line)] text-mist hover:text-paper"
            }`}
          >
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}
