"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Check, ChevronDown, HeartHandshake, Plus, Search } from "lucide-react";
import styles from "./SoulsWorkspace.module.css";

export type DrawerTabItem = {
  id: string;
  label: string;
  count?: number;
  active: boolean;
  href?: string;
  onSelect?: () => void;
};

export function FollowupDrawerNav({
  drawers,
  subItems,
}: {
  drawers: DrawerTabItem[];
  subItems: DrawerTabItem[];
}) {
  const renderItem = (item: DrawerTabItem, className: string) => {
    const content = (
      <>
        <span>{item.label}</span>
        {Boolean(item.count) && <span className={styles.count}>{item.count}</span>}
      </>
    );
    if (item.href) {
      return (
        <Link
          key={item.id}
          href={item.href}
          className={className}
          aria-current={item.active ? "page" : undefined}
        >
          {content}
        </Link>
      );
    }
    return (
      <button
        key={item.id}
        type="button"
        className={className}
        aria-current={item.active ? "true" : undefined}
        onClick={item.onSelect}
      >
        {content}
      </button>
    );
  };

  return (
    <div className={styles.drawerStack}>
      <nav className={styles.drawerBar} aria-label="Tiroirs Invités et Suivi">
        {drawers.map(item => renderItem(item, styles.drawerTab))}
      </nav>
      {subItems.length > 1 && (
        <nav className={styles.subBar} aria-label="Sous-vues du tiroir">
          {subItems.map(item => renderItem(item, styles.subTab))}
        </nav>
      )}
    </div>
  );
}

export function FollowupHeading({
  title,
  count,
  onAdd,
  tools,
}: {
  title: string;
  count?: string;
  onAdd?: () => void;
  tools?: ReactNode;
}) {
  return (
    <header className={styles.heading}>
      <div className={styles.headingTitle}>
        <h1>{title}</h1>
        {count && <span className={styles.headingCount}>{count}</span>}
      </div>
      {(onAdd || tools) && (
        <div className={styles.headingActions}>
          {tools}
          {onAdd && (
            <button type="button" className={`${styles.control} ${styles.primary}`} onClick={onAdd}>
              <Plus size={17} aria-hidden="true" /> Nouvel invité
            </button>
          )}
        </div>
      )}
    </header>
  );
}

export function SoulListRow({ name, initials, metadata, attendance, status, action = "Ouvrir", expanded, panelId, onToggle }: {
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
      <span className={styles.avatar} aria-hidden="true">{initials || <HeartHandshake size={20} />}</span>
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

export function SoulListEmpty({ filtered, title = "Aucune âme en suivi", description, pending = 0, onReset, onPending }: {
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
      <span className={styles.emptyIcon}><Icon size={22} aria-hidden="true" /></span>
      <h2>{filtered ? "Aucun résultat" : title}</h2>
      {(filtered || description) && <p>{filtered ? "Modifiez votre recherche ou vos filtres." : description}</p>}
      {filtered ? (
        <button type="button" className={styles.control} onClick={onReset}>Effacer les filtres</button>
      ) : pending > 0 && onPending && (
        <button type="button" className={styles.control} onClick={onPending}>Voir les personnes à contacter ({pending})</button>
      )}
    </div>
  );
}
