"use client";

import { Fragment, useEffect, useRef, type ReactNode } from "react";
import Link from "next/link";
import { Check, CheckCircle2, ChevronDown, ChevronRight, HeartHandshake, Plus, Search } from "lucide-react";
import styles from "./SoulsWorkspace.module.css";

export type DrawerTabItem = {
  id: string;
  label: string;
  count?: number;
  showZero?: boolean;
  dot?: "red" | "amber" | "celadon" | "green";
  accent?: "fidelized";
  dividerBefore?: boolean;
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
  const drawerBarRef = useRef<HTMLElement>(null);
  const subBarRef = useRef<HTMLElement>(null);
  const activeDrawerId = drawers.find(d => d.active)?.id || "";
  const activeSubId = subItems.find(s => s.active)?.id || "";

  useEffect(() => {
    const centerActive = (nav: HTMLElement | null) => {
      if (!nav || nav.scrollWidth <= nav.clientWidth + 2) return;
      const activeEl = nav.querySelector<HTMLElement>("[aria-current]");
      activeEl?.scrollIntoView({ inline: "nearest", block: "nearest", behavior: "smooth" });
    };
    centerActive(drawerBarRef.current);
    centerActive(subBarRef.current);
  }, [activeDrawerId, activeSubId]);

  const renderItem = (item: DrawerTabItem, className: string) => {
    const showCount = item.showZero ? typeof item.count === "number" : Boolean(item.count);
    const fullClassName = item.accent === "fidelized" ? `${className} ${styles.subTabFidelized}` : className;
    const content = (
      <>
        {item.dot && <span className={styles.dot} data-tone={item.dot} aria-hidden="true" />}
        {item.accent === "fidelized" && <CheckCircle2 size={14} aria-hidden="true" />}
        <span>{item.label}</span>
        {showCount && <span className={styles.count}>{item.count}</span>}
      </>
    );
    const node = item.href ? (
      <Link
        href={item.href}
        className={fullClassName}
        aria-current={item.active ? "page" : undefined}
      >
        {content}
      </Link>
    ) : (
      <button
        type="button"
        className={fullClassName}
        aria-current={item.active ? "true" : undefined}
        onClick={item.onSelect}
      >
        {content}
      </button>
    );
    return (
      <Fragment key={item.id}>
        {item.dividerBefore && <span className={styles.subDivider} aria-hidden="true" />}
        {node}
      </Fragment>
    );
  };

  return (
    <div className={styles.drawerStack}>
      <nav ref={drawerBarRef} className={styles.drawerBar} aria-label="Tiroirs Invités et Suivi">
        {drawers.map(item => renderItem(item, styles.drawerTab))}
      </nav>
      {subItems.length > 1 && (
        <nav ref={subBarRef} className={styles.subBar} aria-label="Sous-vues du tiroir">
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

export function SoulListRow({ name, initials, metadata, attendance, status, action = "Ouvrir", expanded, panelId, modal = false, onToggle }: {
  name: string;
  initials: string;
  metadata?: string;
  attendance?: { cdm: number; culte: number };
  status?: string;
  action?: string;
  expanded: boolean;
  panelId: string;
  modal?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className={styles.personRow}
      data-attendance={Boolean(attendance)}
      aria-haspopup={modal ? "dialog" : undefined}
      aria-expanded={modal ? undefined : expanded}
      aria-controls={!modal && expanded ? panelId : undefined}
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
        <span>{!modal && expanded ? "Fermer" : action}</span>
        {modal
          ? <ChevronRight size={17} aria-hidden="true" />
          : <ChevronDown size={17} aria-hidden="true" />}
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
