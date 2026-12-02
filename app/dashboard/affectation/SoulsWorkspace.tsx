"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Check, ChevronDown, FileText, HeartHandshake, MessageSquare, Plus, Search } from "lucide-react";
import styles from "./SoulsWorkspace.module.css";

function Disclosure({ label, children, active }: { label: ReactNode; children: ReactNode; active?: boolean }) {
  const detailsRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const details = detailsRef.current;
    if (!details) return;
    const dismiss = (event: PointerEvent) => {
      if (details.open && event.target instanceof Node && !details.contains(event.target)) {
        details.open = false;
      }
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, []);

  return (
    <details
      ref={detailsRef}
      className={styles.disclosure}
      onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
          event.currentTarget.open = false;
        }
      }}
      onKeyDown={event => {
        if (event.key === "Escape" && event.currentTarget.open) {
          event.preventDefault();
          event.currentTarget.open = false;
          event.currentTarget.querySelector("summary")?.focus();
        }
      }}
    >
      <summary className={styles.control} data-active={active}>
        {label} <ChevronDown size={15} aria-hidden="true" />
      </summary>
      <div
        className={styles.menu}
        onClick={event => {
          if (!(event.target instanceof Element) || !event.target.closest("button")) return;
          const details = detailsRef.current;
          if (!details) return;
          details.open = false;
          details.querySelector("summary")?.focus();
        }}
      >
        {children}
      </div>
    </details>
  );
}

type ViewOption<T> = { id: T; label: string; count?: number };

export function FollowupViewNav<T extends string>({ current, primary, secondary, onSelect }: {
  current: T;
  primary: ViewOption<T>[];
  secondary: ViewOption<T>[];
  onSelect: (view: T) => void;
}) {
  const optionButton = (option: ViewOption<T>) => (
    <button
      key={option.id}
      type="button"
      className={styles.control}
      aria-current={option.id === current ? "true" : undefined}
      onClick={() => onSelect(option.id)}
    >
      {option.label}
      {Boolean(option.count) && <span className={styles.count}>{option.count}</span>}
    </button>
  );

  return (
    <nav className={styles.navigation} aria-label="Vues du suivi">
      {primary.map(optionButton)}
      {secondary.length > 0 && <Disclosure label={secondary.find(option => option.id === current)?.label ?? "Autres vues"} active={secondary.some(option => option.id === current)}>
        {secondary.map(optionButton)}
      </Disclosure>}
    </nav>
  );
}

export function FollowupHeading({ title, description, onAdd, onWhatsApp, onReport }: {
  title: string;
  description: string;
  onAdd?: () => void;
  onWhatsApp?: () => void;
  onReport?: () => void;
}) {
  return (
    <header className={styles.heading}>
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {(onAdd || onWhatsApp || onReport) && (
        <div className={styles.headingActions}>
          {onAdd && (
            <button type="button" className={`${styles.control} ${styles.primary}`} onClick={onAdd}>
              <Plus size={18} aria-hidden="true" /> Nouvelle âme
            </button>
          )}
          {onWhatsApp && onReport ? (
            <Disclosure label="Comptes rendus">
              <button type="button" className={styles.control} onClick={onWhatsApp}>
                <MessageSquare size={16} aria-hidden="true" /> Mon CR WhatsApp
              </button>
              <button type="button" className={styles.control} onClick={onReport}>
                <FileText size={16} aria-hidden="true" /> CR Call Center
              </button>
            </Disclosure>
          ) : onWhatsApp ? (
            <button type="button" className={styles.control} onClick={onWhatsApp}>
              <MessageSquare size={16} aria-hidden="true" /> Mon CR WhatsApp
            </button>
          ) : onReport && (
            <button type="button" className={styles.control} onClick={onReport}>
              <FileText size={16} aria-hidden="true" /> CR Call Center
            </button>
          )}
        </div>
      )}
    </header>
  );
}

export function SoulListRow({ name, initials, metadata, attendance, status, action = "Voir le suivi", expanded, panelId, onToggle }: {
  name: string;
  initials: string;
  metadata?: string;
  attendance?: { cdm: number; culte: number };
  status?: string;
  action?: string;
  expanded: boolean;
  panelId: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className={styles.personRow}
      data-attendance={Boolean(attendance)}
      aria-expanded={expanded}
      aria-controls={expanded ? panelId : undefined}
      onClick={onToggle}
    >
      <span className={styles.avatar} aria-hidden="true">{initials || <HeartHandshake size={22} />}</span>
      <span className={styles.identity}>
        <strong>{name}</strong>
        {metadata && <span>{metadata}</span>}
      </span>
      <span className={styles.attendance}>
        {attendance && <>
          <span>CDM <strong>{attendance.cdm} %</strong></span>
          <span>Culte <strong>{attendance.culte} %</strong></span>
        </>}
        {status && <span className={styles.fidelised}><Check size={13} aria-hidden="true" /> {status}</span>}
      </span>
      <span className={styles.open}>
        <span>{expanded ? "Fermer" : action}</span>
        <ChevronDown size={17} aria-hidden="true" />
      </span>
    </button>
  );
}

export function SoulListEmpty({ filtered, title = "Aucune âme en suivi", description = "Après un premier contact réussi, les personnes prises en suivi apparaîtront ici.", pending = 0, onReset, onPending }: {
  filtered: boolean;
  title?: string;
  description?: string;
  pending?: number;
  onReset: () => void;
  onPending?: () => void;
}) {
  const Icon = filtered ? Search : HeartHandshake;
  return (
    <div className={styles.empty}>
      <span className={styles.emptyIcon}><Icon size={24} aria-hidden="true" /></span>
      <h2>{filtered ? "Aucun résultat" : title}</h2>
      <p>{filtered ? "Essayez un autre nom ou effacez les filtres." : description}</p>
      {filtered ? (
        <button type="button" className={styles.control} onClick={onReset}>Effacer les filtres</button>
      ) : pending > 0 && onPending && (
        <button type="button" className={styles.control} onClick={onPending}>Voir les personnes à contacter</button>
      )}
    </div>
  );
}
