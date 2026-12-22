"use client";

import { useId, type ReactNode } from "react";
import { CalendarDays, Check, HeartHandshake, UserRound } from "lucide-react";
import CustomDatePicker from "@/components/ui/CustomDatePicker";
import CustomSelect from "@/components/ui/CustomSelect";
import {
  SALON_LOUNGE_BINOME_OPTIONS,
  SALON_LOUNGE_GI_OPTIONS,
  SALON_LOUNGE_MONTHS,
  SALON_LOUNGE_PCNC_OPTIONS,
  SALON_LOUNGE_RDV_OPTIONS,
  SALON_LOUNGE_SERVE_OPTIONS,
  SALON_LOUNGE_VIE_OPTIONS,
  type SalonLoungeFormData,
  type SalonLoungeValidationIssue,
} from "@/lib/salon-lounge";
import styles from "./SalonLoungeFormFields.module.css";

interface Props {
  value: SalonLoungeFormData;
  onChange: (patch: Partial<SalonLoungeFormData>) => void;
  churchName?: string;
  teamFirstNames?: string[];
  issue?: SalonLoungeValidationIssue | null;
}

function Section({
  number,
  title,
  hint,
  icon,
  children,
}: {
  number: string;
  title: string;
  hint: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={styles.section}>
      <header className={styles.sectionHeader}>
        <span className={styles.sectionIcon} aria-hidden="true">
          {icon}
        </span>
        <div>
          <h3>
            <small>{number}</small>
            {title}
          </h3>
          <p>{hint}</p>
        </div>
      </header>
      {children}
    </section>
  );
}

function ChoiceQuestion({
  fieldKey,
  label,
  options,
  value,
  onSelect,
  error,
}: {
  fieldKey: keyof SalonLoungeFormData;
  label: string;
  options: readonly string[];
  value: string;
  onSelect: (choice: string) => void;
  error?: string;
}) {
  return (
    <div className={styles.questionBlock} data-field={fieldKey} data-invalid={Boolean(error)}>
      <div className={styles.questionLabel}>
        {label} <span>*</span>
      </div>
      <div className={styles.choiceGrid} role="radiogroup" aria-label={label}>
        {options.map(option => {
          const selected = value === option;
          return (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={selected}
              className={`${styles.choiceBtn} ${selected ? styles.choiceBtnSelected : ""}`}
              onClick={() => onSelect(option)}
            >
              {selected && <Check size={14} strokeWidth={2.7} aria-hidden="true" />}
              <span>{option}</span>
            </button>
          );
        })}
      </div>
      {error && <p className={styles.fieldError}>{error}</p>}
    </div>
  );
}

function parseArrivalPeriod(value: string): { month: string; year: string } {
  const trimmed = (value || "").trim();
  const yearMatch = trimmed.match(/\b(20\d{2})\b/);
  const matchedMonth = SALON_LOUNGE_MONTHS.find(m =>
    trimmed.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .includes(m.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""))
  );
  return {
    month: matchedMonth || "",
    year: yearMatch ? yearMatch[1] : "",
  };
}

export default function SalonLoungeFormFields({
  value,
  onChange,
  churchName,
  teamFirstNames = [],
  issue,
}: Props) {
  const prefix = useId();
  const idFor = (name: string) => `${prefix}-${name}`;
  const errorFor = (field: keyof SalonLoungeFormData) => (issue?.field === field ? issue.message : undefined);

  const currentYear = new Date().getFullYear();
  const yearOptions = Array.from({ length: 8 }, (_, idx) => String(currentYear + 1 - idx)).map(y => ({
    value: y,
    label: y,
  }));
  const monthOptions = SALON_LOUNGE_MONTHS.map(m => ({ value: m, label: m }));
  const parsedPeriod = parseArrivalPeriod(value.arrivalPeriod);

  const updatePeriodPart = (part: "month" | "year", nextVal: string) => {
    const nextMonth = part === "month" ? nextVal : (parsedPeriod.month || SALON_LOUNGE_MONTHS[new Date().getMonth()]);
    const nextYear = part === "year" ? nextVal : (parsedPeriod.year || String(currentYear));
    onChange({ arrivalPeriod: `${nextMonth} ${nextYear}`.trim() });
  };

  const arrivalChurchLabel = churchName?.trim()
    ? `Période d’arrivée à ${churchName.trim()}`
    : "Période d’arrivée à l’église";

  const teamDatalistId = teamFirstNames.length > 0 ? idFor("team-names") : undefined;

  return (
    <div className={styles.fields}>
      {teamDatalistId && (
        <datalist id={teamDatalistId}>
          {teamFirstNames.map(name => (
            <option key={name} value={name} />
          ))}
        </datalist>
      )}

      <Section
        number="01"
        title="Réception & Équipe"
        hint="Date de l’échange au salon lounge et équipe d’accueil présente."
        icon={<CalendarDays size={19} />}
      >
        <div className={styles.grid}>
          <div
            className={styles.field}
            data-field="receptionDate"
            data-invalid={Boolean(errorFor("receptionDate"))}
          >
            <label>
              Date de réception au salon lounge <span>*</span>
            </label>
            <CustomDatePicker
              value={value.receptionDate || ""}
              onChange={receptionDate => onChange({ receptionDate })}
              placeholder="Choisir une date"
              ariaLabel="Date de réception au salon lounge"
            />
            {errorFor("receptionDate") && <p className={styles.fieldError}>{errorFor("receptionDate")}</p>}
          </div>

          <div
            className={styles.field}
            data-field="arrivalPeriod"
            data-invalid={Boolean(errorFor("arrivalPeriod"))}
          >
            <label>
              {arrivalChurchLabel} <span>*</span>
              <small>Mois et année</small>
            </label>
            <div className={styles.periodGrid}>
              <CustomSelect
                ariaLabel="Mois d’arrivée"
                value={parsedPeriod.month}
                placeholder="Mois"
                searchable={false}
                options={monthOptions}
                onChange={month => updatePeriodPart("month", month)}
              />
              <CustomSelect
                ariaLabel="Année d’arrivée"
                value={parsedPeriod.year}
                placeholder="Année"
                searchable={false}
                options={yearOptions}
                onChange={year => updatePeriodPart("year", year)}
              />
            </div>
            {errorFor("arrivalPeriod") && <p className={styles.fieldError}>{errorFor("arrivalPeriod")}</p>}
          </div>

          <div
            className={styles.field}
            data-field="leaderFirstName"
            data-invalid={Boolean(errorFor("leaderFirstName"))}
          >
            <label htmlFor={idFor("leaderFirstName")}>
              Prénom du Leader au salon lounge <span>*</span>
            </label>
            <input
              id={idFor("leaderFirstName")}
              type="text"
              required
              list={teamDatalistId}
              className={styles.input}
              value={value.leaderFirstName}
              onChange={e => onChange({ leaderFirstName: e.target.value })}
              placeholder="Prénom du leader"
            />
            {errorFor("leaderFirstName") && <p className={styles.fieldError}>{errorFor("leaderFirstName")}</p>}
          </div>

          <div
            className={styles.field}
            data-field="partnerCounselorFirstName"
            data-invalid={Boolean(errorFor("partnerCounselorFirstName"))}
          >
            <label htmlFor={idFor("partnerCounselorFirstName")}>
              Prénom du conseiller binôme <span>*</span>
            </label>
            <input
              id={idFor("partnerCounselorFirstName")}
              type="text"
              required
              list={teamDatalistId}
              className={styles.input}
              value={value.partnerCounselorFirstName}
              onChange={e => onChange({ partnerCounselorFirstName: e.target.value })}
              placeholder="Prénom du binôme"
            />
            {errorFor("partnerCounselorFirstName") && (
              <p className={styles.fieldError}>{errorFor("partnerCounselorFirstName")}</p>
            )}
          </div>
        </div>
      </Section>

      <Section
        number="02"
        title="Nouveau membre"
        hint="Identité et contact de la personne reçue au salon lounge."
        icon={<UserRound size={19} />}
      >
        <div className={styles.grid}>
          <div
            className={styles.field}
            data-field="memberFullName"
            data-invalid={Boolean(errorFor("memberFullName"))}
          >
            <label htmlFor={idFor("memberFullName")}>
              Nom &amp; Prénom du nouveau membre <span>*</span>
            </label>
            <input
              id={idFor("memberFullName")}
              type="text"
              required
              autoComplete="name"
              className={styles.input}
              value={value.memberFullName}
              onChange={e => onChange({ memberFullName: e.target.value })}
              placeholder="Nom et prénom"
            />
            {errorFor("memberFullName") && <p className={styles.fieldError}>{errorFor("memberFullName")}</p>}
          </div>

          <div
            className={styles.field}
            data-field="memberPhone"
            data-invalid={Boolean(errorFor("memberPhone"))}
          >
            <label htmlFor={idFor("memberPhone")}>
              Numéro de téléphone du nouveau membre <span>*</span>
            </label>
            <input
              id={idFor("memberPhone")}
              type="tel"
              required
              autoComplete="tel"
              className={styles.input}
              value={value.memberPhone}
              onChange={e => onChange({ memberPhone: e.target.value.replace(/[^0-9+\-\s()]/g, "") })}
              placeholder="+32 470 12 34 56"
            />
            {errorFor("memberPhone") && <p className={styles.fieldError}>{errorFor("memberPhone")}</p>}
          </div>
        </div>
      </Section>

      <Section
        number="03"
        title="Parcours, souhaits & échange"
        hint="Sélectionnez la réponse adaptée pour chaque étape de l’intégration."
        icon={<HeartHandshake size={19} />}
      >
        <div className={styles.questionsList}>
          <ChoiceQuestion
            fieldKey="pcncStatus"
            label="PCNC"
            options={SALON_LOUNGE_PCNC_OPTIONS}
            value={value.pcncStatus}
            onSelect={pcncStatus => onChange({ pcncStatus })}
            error={errorFor("pcncStatus")}
          />

          <ChoiceQuestion
            fieldKey="impactGroupsInterest"
            label="Souhaite vivement intégrer les groupes d’impact"
            options={SALON_LOUNGE_GI_OPTIONS}
            value={value.impactGroupsInterest}
            onSelect={impactGroupsInterest => onChange({ impactGroupsInterest })}
            error={errorFor("impactGroupsInterest")}
          />

          <ChoiceQuestion
            fieldKey="pastoralAppointment"
            label="Souhaite un RDV pastoral"
            options={SALON_LOUNGE_RDV_OPTIONS}
            value={value.pastoralAppointment}
            onSelect={pastoralAppointment => onChange({ pastoralAppointment })}
            error={errorFor("pastoralAppointment")}
          />

          <ChoiceQuestion
            fieldKey="lifeGroupVisit"
            label="Besoin de visite des groupes de VIE"
            options={SALON_LOUNGE_VIE_OPTIONS}
            value={value.lifeGroupVisit}
            onSelect={lifeGroupVisit => onChange({ lifeGroupVisit })}
            error={errorFor("lifeGroupVisit")}
          />

          <ChoiceQuestion
            fieldKey="partnerAccompaniment"
            label="Souhaite être accompagné(e) en binôme"
            options={SALON_LOUNGE_BINOME_OPTIONS}
            value={value.partnerAccompaniment}
            onSelect={partnerAccompaniment => onChange({ partnerAccompaniment })}
            error={errorFor("partnerAccompaniment")}
          />

          <ChoiceQuestion
            fieldKey="desireToServe"
            label="Désire servir dans un département ?"
            options={SALON_LOUNGE_SERVE_OPTIONS}
            value={value.desireToServe}
            onSelect={desireToServe => onChange({ desireToServe })}
            error={errorFor("desireToServe")}
          />
        </div>

        <div className={styles.notesGroup}>
          <div
            className={`${styles.field} ${value.desireToServe === "Oui" ? styles.departmentHighlight : ""}`}
            data-field="serviceDepartment"
          >
            <label htmlFor={idFor("serviceDepartment")}>
              Préciser le département si le nouveau membre désire servir
              <small>Facultatif</small>
            </label>
            <textarea
              id={idFor("serviceDepartment")}
              rows={2}
              className={styles.textarea}
              style={{ minHeight: 72 }}
              value={value.serviceDepartment}
              onChange={e => onChange({ serviceDepartment: e.target.value })}
              placeholder="Ex. Accueil, Intégration, Médias, Louange, Logistique…"
            />
          </div>

          <div className={styles.field} data-field="interests">
            <label htmlFor={idFor("interests")}>
              Centre d’intérêt
              <small>Facultatif</small>
            </label>
            <textarea
              id={idFor("interests")}
              rows={2}
              className={styles.textarea}
              style={{ minHeight: 76 }}
              value={value.interests}
              onChange={e => onChange({ interests: e.target.value })}
              placeholder="Centres d’intérêt, passions, domaines d’affinité…"
            />
          </div>

          <div className={styles.field} data-field="exchangeComment">
            <label htmlFor={idFor("exchangeComment")}>
              Commentaire sur l’échange et autres besoins non énumérés
              <small>Facultatif</small>
            </label>
            <textarea
              id={idFor("exchangeComment")}
              rows={3}
              className={styles.textarea}
              value={value.exchangeComment}
              onChange={e => onChange({ exchangeComment: e.target.value })}
              placeholder="Points clés de l’échange, sujet de prière ou besoin particulier…"
            />
          </div>
        </div>
      </Section>
    </div>
  );
}
