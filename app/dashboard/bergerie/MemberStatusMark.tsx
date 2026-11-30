import { Check, ChevronDown, X } from "lucide-react";
import { MEMBER_STATUS_MARKS } from "@/lib/bergerie-export";
import styles from "./MemberStatusMark.module.css";

export default function MemberStatusMark({ label, value, readOnly, onChange }: {
  label: string;
  value?: boolean;
  readOnly: boolean;
  onChange: (value: boolean) => void;
}) {
  const status = value ? "yes" : "no";
  const text = `${label} : ${value ? "Oui" : "Non"}`;
  const Icon = value ? Check : X;

  return <span className={styles.mark} data-status={status} title={text}
    role={readOnly ? "img" : undefined} aria-label={readOnly ? text : undefined}>
    <Icon size={17} strokeWidth={2.6} aria-hidden="true" />
    {!readOnly && <>
      <ChevronDown className={styles.chevron} size={11} aria-hidden="true" />
      <select className={styles.control} value={status} aria-label={label}
        onChange={event => onChange(event.target.value === "yes")}>
        <option value="yes">{MEMBER_STATUS_MARKS.yes} Oui</option>
        <option value="no">{MEMBER_STATUS_MARKS.no} Non</option>
      </select>
    </>}
  </span>;
}
