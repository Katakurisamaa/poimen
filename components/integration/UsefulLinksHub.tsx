"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  Check,
  Copy,
  ExternalLink,
  Globe,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  MessageCircle,
  Plus,
  Save,
  ShieldCheck,
  Trash2,
  Unlock,
} from "lucide-react";
import PoimenLoader from "@/components/brand/PoimenLoader";
import { useFeedback } from "@/components/experience/FeedbackProvider";
import { getActiveContext, getActiveUserInfo, readJsonStorage } from "@/lib/client-session";
import { getFreshAccessToken } from "@/lib/supabase";
import {
  shortCellulesUrl,
  shortFollowupPortalUrl,
  shortInviteUrl,
  shortSalonLoungeUrl,
  shortServicePortalUrl,
} from "@/lib/short-links";
import {
  buildUsefulLinksWhatsAppMessage,
  DEFAULT_CHURCH_USEFUL_LINKS,
  normalizeUsefulUrl,
  sanitizeCustomUsefulLinks,
  type CustomUsefulLinkItem,
  type ShareableUsefulLink,
} from "@/lib/useful-links";
import {
  createCounselorFollowupLinkAction,
  createServiceShareLinkAction,
  getUsefulLinksHubDataAction,
  saveChurchUsefulLinksAction,
  setCounselorFollowupLinkAccessAction,
  setServiceShareLinkAccessAction,
  updateCounselorFollowupPinAction,
  updateServiceSharePinAction,
} from "@/app/actions/auth";
import styles from "./UsefulLinksHub.module.css";

interface PortalState {
  exists: boolean;
  active: boolean;
  hasPin?: boolean;
  token: string | null;
  lastUsedAt?: string | null;
  revokedAt?: string | null;
}

function randomPin4() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

function readStoredLinkMeta(key: string): { token: string; pin: string } {
  if (typeof window === "undefined" || !key) return { token: "", pin: "" };
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return { token: "", pin: "" };
    const parsed = JSON.parse(raw);
    return {
      token: typeof parsed?.token === "string" ? parsed.token.trim() : "",
      pin: typeof parsed?.pin === "string" ? parsed.pin.trim() : "",
    };
  } catch {
    return { token: "", pin: "" };
  }
}

function writeStoredLinkMeta(key: string, next: { token?: string; pin?: string }) {
  if (typeof window === "undefined" || !key) return;
  try {
    const prev = readStoredLinkMeta(key);
    localStorage.setItem(
      key,
      JSON.stringify({
        token: next.token !== undefined ? next.token : prev.token,
        pin: next.pin !== undefined ? next.pin : prev.pin,
      })
    );
  } catch {
    // Ignore storage errors.
  }
}

export default function UsefulLinksHub() {
  const { notify } = useFeedback();

  const [origin, setOrigin] = useState("");
  const [churchId, setChurchId] = useState("");
  const [churchName, setChurchName] = useState("");
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [missingMigration, setMissingMigration] = useState(false);

  const [customLinks, setCustomLinks] = useState<CustomUsefulLinkItem[]>(() =>
    DEFAULT_CHURCH_USEFUL_LINKS.map(item => ({ ...item }))
  );
  const [dirtyCustom, setDirtyCustom] = useState(false);
  const [savingCustom, setSavingCustom] = useState(false);

  const [followup, setFollowup] = useState<PortalState>({ exists: false, active: false, token: null });
  const [followupPinDraft, setFollowupPinDraft] = useState(() => randomPin4());
  const [followupSavedPin, setFollowupSavedPin] = useState("");
  const [followupBusy, setFollowupBusy] = useState(false);

  const [service, setService] = useState<PortalState>({ exists: false, active: false, hasPin: false, token: null });
  const [servicePinDraft, setServicePinDraft] = useState(() => randomPin4());
  const [serviceSavedPin, setServiceSavedPin] = useState("");
  const [serviceBusy, setServiceBusy] = useState(false);

  const [copiedId, setCopiedId] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>(["poimen-invites"]);
  const [presetMode, setPresetMode] = useState<"guests" | "team" | "all" | "custom">("guests");
  const [messageHeading, setMessageHeading] = useState("LIENS UTILES");
  const [messageClosing, setMessageClosing] = useState("Demeurez abondamment bénis ✨");
  const [includeKnownPins, setIncludeKnownPins] = useState(false);

  const followupStorageKey = churchId ? `poimen_followup_share_v2_${churchId}` : "";
  const serviceStorageKey = churchId ? `poimen_service_share_v2_${churchId}` : "";
  const customLocalStorageKey = churchId ? `poimen_church_useful_links_v1_${churchId}` : "";

  const loadHub = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    const currentOrigin = typeof window !== "undefined" ? window.location.origin : "";
    setOrigin(currentOrigin);

    const ctx = getActiveContext();
    const userInfo = getActiveUserInfo();
    const selectedChurch = readJsonStorage<{ id?: string; name?: string }>("selected_church");
    const resolvedChurchId = ctx?.church_id || selectedChurch?.id || userInfo?.churchId || "";
    const resolvedChurchName = selectedChurch?.name || "";

    if (!resolvedChurchId || resolvedChurchId === "default") {
      setLoading(false);
      setLoadError("Sélectionnez une église active pour gérer les liens utiles.");
      return;
    }

    setChurchId(resolvedChurchId);
    if (resolvedChurchName) setChurchName(resolvedChurchName);

    const storedFollowup = readStoredLinkMeta(`poimen_followup_share_v2_${resolvedChurchId}`);
    const storedService = readStoredLinkMeta(`poimen_service_share_v2_${resolvedChurchId}`);
    setFollowupSavedPin(storedFollowup.pin);
    setServiceSavedPin(storedService.pin);

    try {
      const accessToken = await getFreshAccessToken();
      let res = await getUsefulLinksHubDataAction(resolvedChurchId, accessToken || undefined);
      if (!res.success && /non authentifi/i.test(res.error || "")) {
        const refreshed = await getFreshAccessToken(true);
        if (refreshed) {
          res = await getUsefulLinksHubDataAction(resolvedChurchId, refreshed);
        }
      }

      if (!res.success) {
        setLoadError(res.error || "Impossible de charger les liens utiles.");
        return;
      }

      setCanManage(res.canManage);
      if (res.churchName) setChurchName(res.churchName);
      setMissingMigration(res.missingUsefulLinksMigration);

      let loadedCustom = res.customLinks;
      if (!res.customized) {
        const localSaved = readJsonStorage<CustomUsefulLinkItem[]>(`poimen_church_useful_links_v1_${resolvedChurchId}`);
        if (Array.isArray(localSaved) && localSaved.length > 0) {
          loadedCustom = sanitizeCustomUsefulLinks(localSaved);
        }
      }
      setCustomLinks(loadedCustom);
      setDirtyCustom(false);

      const resolvedFollowupToken = res.followupLink.token || (res.followupLink.exists ? storedFollowup.token || null : null);
      if (res.followupLink.token) {
        writeStoredLinkMeta(`poimen_followup_share_v2_${resolvedChurchId}`, { token: res.followupLink.token });
      }
      setFollowup({
        exists: res.followupLink.exists,
        active: res.followupLink.active,
        token: resolvedFollowupToken,
        lastUsedAt: res.followupLink.lastUsedAt,
        revokedAt: res.followupLink.revokedAt,
      });

      const resolvedServiceToken = res.serviceLink.token || (res.serviceLink.exists ? storedService.token || null : null);
      if (res.serviceLink.token) {
        writeStoredLinkMeta(`poimen_service_share_v2_${resolvedChurchId}`, { token: res.serviceLink.token });
      }
      setService({
        exists: res.serviceLink.exists,
        active: res.serviceLink.active,
        hasPin: res.serviceLink.hasPin,
        token: resolvedServiceToken,
        lastUsedAt: res.serviceLink.lastUsedAt,
        revokedAt: res.serviceLink.revokedAt,
      });

      const defaultGuestIds = [
        "poimen-invites",
        "poimen-salon-lounge",
        ...loadedCustom
          .filter(item => item.audience === "guests" && Boolean(normalizeUsefulUrl(item.url)))
          .map(item => `custom-${item.id}`),
      ];
      setSelectedIds(defaultGuestIds);
      setPresetMode("guests");
    } catch {
      setLoadError("Impossible de charger les liens utiles. Vérifiez votre connexion.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHub();
  }, [loadHub]);

  const inviteUrl = useMemo(() => (churchId ? shortInviteUrl(churchId, origin) : ""), [churchId, origin]);
  const salonLoungeUrl = useMemo(() => (churchId ? shortSalonLoungeUrl(churchId, origin) : ""), [churchId, origin]);
  const cellulesUrl = useMemo(() => shortCellulesUrl(origin), [origin]);
  const followupUrl = useMemo(
    () => (followup.token ? shortFollowupPortalUrl(followup.token, origin) : ""),
    [followup.token, origin]
  );
  const servicePlanningUrl = useMemo(
    () => (service.token ? shortServicePortalUrl(service.token, "planning", origin) : ""),
    [service.token, origin]
  );
  const servicePosUrl = useMemo(
    () => (service.token ? shortServicePortalUrl(service.token, "positionnement", origin) : ""),
    [service.token, origin]
  );
  const serviceCrUrl = useMemo(
    () => (service.token ? shortServicePortalUrl(service.token, "cr_culte", origin) : ""),
    [service.token, origin]
  );

  const allShareableLinks = useMemo<ShareableUsefulLink[]>(() => {
    const list: ShareableUsefulLink[] = [];
    if (inviteUrl) {
      list.push({ id: "poimen-invites", label: "Fichier invités", url: inviteUrl, audience: "guests" });
    }
    if (salonLoungeUrl) {
      list.push({ id: "poimen-salon-lounge", label: "Fichier salon lounge", url: salonLoungeUrl, audience: "guests" });
    }
    for (const item of customLinks) {
      const normalized = normalizeUsefulUrl(item.url);
      if (item.label.trim() && normalized) {
        list.push({
          id: `custom-${item.id}`,
          label: item.label.trim(),
          url: normalized,
          audience: item.audience,
        });
      }
    }
    if (cellulesUrl) {
      list.push({ id: "poimen-cellules", label: "Cellules de maison", url: cellulesUrl, audience: "guests" });
    }
    if (followupUrl && followup.active) {
      list.push({
        id: "poimen-followup",
        label: "Suivi terrain",
        url: followupUrl,
        audience: "team",
        note: includeKnownPins && followupSavedPin ? `Code PIN : ${followupSavedPin}` : undefined,
      });
    }
    if (servicePlanningUrl && service.active) {
      const pinNote = includeKnownPins && serviceSavedPin ? `Code PIN : ${serviceSavedPin}` : undefined;
      list.push({
        id: "poimen-planning",
        label: "Planning du mois",
        url: servicePlanningUrl,
        audience: "team",
        note: pinNote,
      });
      list.push({
        id: "poimen-positions",
        label: "Positionnement au culte",
        url: servicePosUrl,
        audience: "team",
        note: pinNote,
      });
      list.push({
        id: "poimen-cr-culte",
        label: "CR du culte",
        url: serviceCrUrl,
        audience: "team",
        note: pinNote,
      });
    }
    return list;
  }, [
    inviteUrl,
    salonLoungeUrl,
    customLinks,
    cellulesUrl,
    followupUrl,
    followup.active,
    followupSavedPin,
    servicePlanningUrl,
    servicePosUrl,
    serviceCrUrl,
    service.active,
    serviceSavedPin,
    includeKnownPins,
  ]);

  const selectedShareableLinks = useMemo(() => {
    const selectedSet = new Set(selectedIds);
    return allShareableLinks.filter(item => selectedSet.has(item.id));
  }, [allShareableLinks, selectedIds]);

  const hasSelectedPinLinkWithKnownPin = useMemo(() => {
    const selectedSet = new Set(selectedIds);
    const hasFollowupPin = selectedSet.has("poimen-followup") && Boolean(followupSavedPin);
    const hasServicePin =
      (selectedSet.has("poimen-planning") || selectedSet.has("poimen-positions") || selectedSet.has("poimen-cr-culte")) &&
      Boolean(serviceSavedPin);
    return hasFollowupPin || hasServicePin;
  }, [selectedIds, followupSavedPin, serviceSavedPin]);

  const whatsappMessage = useMemo(
    () =>
      buildUsefulLinksWhatsAppMessage({
        churchName,
        heading: messageHeading,
        items: selectedShareableLinks,
        closing: messageClosing,
      }),
    [churchName, messageHeading, selectedShareableLinks, messageClosing]
  );

  const handleCopyText = async (id: string, text: string, successLabel = "Lien copié.") => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      notify(successLabel);
      window.setTimeout(() => setCopiedId(prev => (prev === id ? "" : prev)), 1800);
    } catch {
      notify("Copie impossible sur cet appareil.");
    }
  };

  const toggleSelect = (id: string) => {
    setPresetMode("custom");
    setSelectedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const applyPreset = (mode: "guests" | "team" | "all") => {
    setPresetMode(mode);
    if (mode === "guests") {
      setSelectedIds(
        allShareableLinks
          .filter(item => item.audience === "guests" && item.id !== "poimen-cellules")
          .map(item => item.id)
      );
      return;
    }
    if (mode === "team") {
      setSelectedIds(allShareableLinks.filter(item => item.audience === "team").map(item => item.id));
      return;
    }
    setSelectedIds(allShareableLinks.map(item => item.id));
  };

  const handleUpdateCustomRow = (index: number, patch: Partial<CustomUsefulLinkItem>) => {
    setCustomLinks(prev => prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item)));
    setDirtyCustom(true);
  };

  const handleAddCustomRow = () => {
    const id = `lien-${Date.now().toString(36)}`;
    setCustomLinks(prev => [...prev, { id, label: "", url: "", audience: "guests" }]);
    setDirtyCustom(true);
  };

  const handleRemoveCustomRow = (index: number) => {
    const removed = customLinks[index];
    setCustomLinks(prev => prev.filter((_, idx) => idx !== index));
    if (removed) {
      setSelectedIds(prev => prev.filter(id => id !== `custom-${removed.id}`));
    }
    setDirtyCustom(true);
  };

  const handleSaveCustomLinks = async () => {
    if (!churchId || savingCustom || !canManage) return;
    const cleaned = sanitizeCustomUsefulLinks(customLinks);
    setSavingCustom(true);
    try {
      if (customLocalStorageKey) {
        try {
          localStorage.setItem(customLocalStorageKey, JSON.stringify(cleaned));
        } catch {
          // Ignore storage errors.
        }
      }
      const accessToken = await getFreshAccessToken();
      let res = await saveChurchUsefulLinksAction({
        churchId,
        items: cleaned,
        accessToken: accessToken || undefined,
      });
      if (!res.success && /non authentifi/i.test(res.error || "")) {
        const refreshed = await getFreshAccessToken(true);
        if (refreshed) {
          res = await saveChurchUsefulLinksAction({ churchId, items: cleaned, accessToken: refreshed });
        }
      }

      setCustomLinks(cleaned.length > 0 ? cleaned : DEFAULT_CHURCH_USEFUL_LINKS.map(item => ({ ...item })));
      setDirtyCustom(false);

      if (!res.success) {
        if (res.missingMigration) {
          setMissingMigration(true);
          notify("Liens enregistrés sur cet appareil. Exécutez la migration SQL pour synchroniser toute l’équipe.");
        } else {
          notify(res.error || "Erreur lors de l’enregistrement.");
        }
        return;
      }

      setMissingMigration(false);
      notify("Liens utiles enregistrés.");

      if (presetMode === "guests") {
        setSelectedIds([
          "poimen-invites",
          "poimen-salon-lounge",
          ...cleaned.filter(item => item.audience === "guests" && Boolean(item.url)).map(item => `custom-${item.id}`),
        ]);
      }
    } finally {
      setSavingCustom(false);
    }
  };

  const handleFollowupPinSave = async (forceInitPermanent = false) => {
    if (!churchId || followupBusy) return;
    const cleanPin = followupPinDraft.replace(/\D/g, "").slice(0, 4);
    if (!/^\d{4}$/.test(cleanPin)) {
      notify("Saisissez un code PIN à 4 chiffres.");
      return;
    }
    setFollowupBusy(true);
    try {
      const accessToken = await getFreshAccessToken();
      const shouldCreate = forceInitPermanent || !followup.exists;
      const runCall = (tok?: string) =>
        shouldCreate
          ? createCounselorFollowupLinkAction({ churchId, pinCode: cleanPin, accessToken: tok })
          : updateCounselorFollowupPinAction({
              churchId,
              pinCode: cleanPin,
              accessToken: tok,
              knownToken: followup.token || undefined,
            });
      let res = await runCall(accessToken || undefined);
      if (!res.success && /non authentifi/i.test(res.error || "")) {
        const refreshed = await getFreshAccessToken(true);
        if (refreshed) res = await runCall(refreshed);
      }
      if (!res.success) {
        notify(res.error || "Impossible de mettre à jour le PIN.");
        return;
      }
      const nextToken = res.token || followup.token;
      setFollowup(prev => ({
        ...prev,
        exists: true,
        active: res.active,
        token: nextToken,
        revokedAt: res.active ? null : prev.revokedAt,
      }));
      setFollowupSavedPin(res.pinCode);
      setFollowupPinDraft(randomPin4());
      writeStoredLinkMeta(followupStorageKey, { token: nextToken || "", pin: res.pinCode });
      notify(
        res.updatedPinOnly
          ? `PIN Suivi terrain modifié (${res.pinCode}). Le lien reste identique.`
          : `Lien permanent Suivi terrain activé (PIN : ${res.pinCode}).`
      );
    } finally {
      setFollowupBusy(false);
    }
  };

  const handleFollowupToggleAccess = async (enabled: boolean) => {
    if (!churchId || followupBusy) return;
    setFollowupBusy(true);
    try {
      const accessToken = await getFreshAccessToken();
      const res = await setCounselorFollowupLinkAccessAction({
        churchId,
        enabled,
        accessToken: accessToken || undefined,
      });
      if (!res.success) {
        notify(res.error || "Impossible de modifier l’accès.");
        return;
      }
      setFollowup(prev => ({
        ...prev,
        exists: res.exists,
        active: res.active,
        token: res.token || prev.token,
        revokedAt: res.revokedAt,
      }));
      notify(enabled ? "Accès Suivi terrain rétabli." : "Accès Suivi terrain coupé.");
    } finally {
      setFollowupBusy(false);
    }
  };

  const handleServicePinSave = async (forceInitPermanent = false) => {
    if (!churchId || serviceBusy) return;
    const cleanPin = servicePinDraft.replace(/\D/g, "").slice(0, 4);
    if (!/^\d{4}$/.test(cleanPin)) {
      notify("Saisissez un code PIN à 4 chiffres.");
      return;
    }
    setServiceBusy(true);
    try {
      const accessToken = await getFreshAccessToken();
      const shouldCreate = forceInitPermanent || !service.exists;
      const runCall = (tok?: string) =>
        shouldCreate
          ? createServiceShareLinkAction({ churchId, pinCode: cleanPin, accessToken: tok })
          : updateServiceSharePinAction({
              churchId,
              pinCode: cleanPin,
              accessToken: tok,
              knownToken: service.token || undefined,
            });
      let res = await runCall(accessToken || undefined);
      if (!res.success && /non authentifi/i.test(res.error || "")) {
        const refreshed = await getFreshAccessToken(true);
        if (refreshed) res = await runCall(refreshed);
      }
      if (!res.success) {
        notify(res.error || "Impossible de mettre à jour le PIN.");
        return;
      }
      const nextToken = res.token || service.token;
      setService(prev => ({
        ...prev,
        exists: true,
        active: res.active,
        hasPin: true,
        token: nextToken,
        revokedAt: res.active ? null : prev.revokedAt,
      }));
      setServiceSavedPin(res.pinCode);
      setServicePinDraft(randomPin4());
      writeStoredLinkMeta(serviceStorageKey, { token: nextToken || "", pin: res.pinCode });
      notify(
        res.updatedPinOnly
          ? `PIN Service & Culte modifié (${res.pinCode}). Les liens restent identiques.`
          : `Lien permanent Service & Culte activé (PIN : ${res.pinCode}).`
      );
    } finally {
      setServiceBusy(false);
    }
  };

  const handleServiceToggleAccess = async (enabled: boolean) => {
    if (!churchId || serviceBusy) return;
    setServiceBusy(true);
    try {
      const accessToken = await getFreshAccessToken();
      const res = await setServiceShareLinkAccessAction({
        churchId,
        enabled,
        accessToken: accessToken || undefined,
      });
      if (!res.success) {
        notify(res.error || "Impossible de modifier l’accès.");
        return;
      }
      setService(prev => ({
        ...prev,
        exists: res.exists,
        active: res.active,
        hasPin: res.hasPin,
        token: res.token || prev.token,
        revokedAt: res.revokedAt,
      }));
      notify(enabled ? "Accès Service & Culte rétabli." : "Accès Service & Culte coupé.");
    } finally {
      setServiceBusy(false);
    }
  };

  if (loading) {
    return (
      <div className={styles.page}>
        <PoimenLoader label="Chargement des liens utiles…" />
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <h1>Liens utiles</h1>
          <p>
            Tous vos liens courts permanents{churchName ? ` · ${churchName}` : ""}, regroupés pour copier ou partager sur WhatsApp.
          </p>
        </div>
      </header>

      {loadError && (
        <div className={styles.noticeBanner} role="alert">
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
          <span>{loadError}</span>
        </div>
      )}

      {missingMigration && canManage && (
        <div className={styles.noticeBanner}>
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
          <span>
            Exécutez la migration SQL <code>202612220002_permanent_links_and_useful_links.sql</code> dans Supabase pour synchroniser les liens permanents et personnalisés sur tous les appareils.
          </span>
        </div>
      )}

      <div className={styles.layout}>
        <div className={styles.column}>
          {/* CARD 1: Church & Guest Links */}
          <section className={styles.card} aria-labelledby="section-church-links">
            <div className={styles.cardHeader}>
              <div className={styles.cardTitleGroup}>
                <span className={styles.cardIcon}><Globe size={17} aria-hidden="true" /></span>
                <div>
                  <h2 id="section-church-links">Liens d’accueil &amp; de l’église</h2>
                  <small>Cochez ceux à inclure dans votre message WhatsApp</small>
                </div>
              </div>
            </div>

            <div className={styles.linkList}>
              {/* Built-in Fiche invités */}
              {inviteUrl && (
                <div className={`${styles.linkRow} ${selectedIds.includes("poimen-invites") ? styles.linkRowSelected : ""}`}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={selectedIds.includes("poimen-invites")}
                    aria-label="Inclure Fichier invités"
                    className={`${styles.checkboxBtn} ${selectedIds.includes("poimen-invites") ? styles.checkboxBtnChecked : ""}`}
                    onClick={() => toggleSelect("poimen-invites")}
                  >
                    {selectedIds.includes("poimen-invites") && <Check size={13} strokeWidth={3} />}
                  </button>
                  <div className={styles.linkMeta}>
                    <div className={styles.linkTitleRow}>
                      <span className={styles.linkLabel}>Fichier invités</span>
                      <span className={styles.audienceTag}>Invités</span>
                    </div>
                    <span className={styles.linkUrl}>{inviteUrl}</span>
                  </div>
                  <div className={styles.rowActions}>
                    <button
                      type="button"
                      className={styles.copyBtn}
                      onClick={() => void handleCopyText("poimen-invites", inviteUrl)}
                    >
                      {copiedId === "poimen-invites" ? <Check size={13} /> : <Copy size={13} />}
                      <span>{copiedId === "poimen-invites" ? "Copié" : "Copier"}</span>
                    </button>
                    <a
                      href={inviteUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={styles.iconBtn}
                      title="Ouvrir"
                    >
                      <ExternalLink size={14} />
                    </a>
                  </div>
                </div>
              )}

              {/* Built-in Fiche Salon Lounge */}
              {salonLoungeUrl && (
                <div className={`${styles.linkRow} ${selectedIds.includes("poimen-salon-lounge") ? styles.linkRowSelected : ""}`}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={selectedIds.includes("poimen-salon-lounge")}
                    aria-label="Inclure Fichier salon lounge"
                    className={`${styles.checkboxBtn} ${selectedIds.includes("poimen-salon-lounge") ? styles.checkboxBtnChecked : ""}`}
                    onClick={() => toggleSelect("poimen-salon-lounge")}
                  >
                    {selectedIds.includes("poimen-salon-lounge") && <Check size={13} strokeWidth={3} />}
                  </button>
                  <div className={styles.linkMeta}>
                    <div className={styles.linkTitleRow}>
                      <span className={styles.linkLabel}>Fichier salon lounge</span>
                      <span className={styles.audienceTag}>Invités</span>
                    </div>
                    <span className={styles.linkUrl}>{salonLoungeUrl}</span>
                  </div>
                  <div className={styles.rowActions}>
                    <button
                      type="button"
                      className={styles.copyBtn}
                      onClick={() => void handleCopyText("poimen-salon-lounge", salonLoungeUrl)}
                    >
                      {copiedId === "poimen-salon-lounge" ? <Check size={13} /> : <Copy size={13} />}
                      <span>{copiedId === "poimen-salon-lounge" ? "Copié" : "Copier"}</span>
                    </button>
                    <a
                      href={salonLoungeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={styles.iconBtn}
                      title="Ouvrir"
                    >
                      <ExternalLink size={14} />
                    </a>
                  </div>
                </div>
              )}

              {/* Built-in Cellules */}
              <div className={`${styles.linkRow} ${selectedIds.includes("poimen-cellules") ? styles.linkRowSelected : ""}`}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={selectedIds.includes("poimen-cellules")}
                  aria-label="Inclure Cellules de maison"
                  className={`${styles.checkboxBtn} ${selectedIds.includes("poimen-cellules") ? styles.checkboxBtnChecked : ""}`}
                  onClick={() => toggleSelect("poimen-cellules")}
                >
                  {selectedIds.includes("poimen-cellules") && <Check size={13} strokeWidth={3} />}
                </button>
                <div className={styles.linkMeta}>
                  <div className={styles.linkTitleRow}>
                    <span className={styles.linkLabel}>Cellules de maison</span>
                    <span className={styles.audienceTag}>Invités</span>
                  </div>
                  <span className={styles.linkUrl}>{cellulesUrl}</span>
                </div>
                <div className={styles.rowActions}>
                  <button
                    type="button"
                    className={styles.copyBtn}
                    onClick={() => void handleCopyText("poimen-cellules", cellulesUrl)}
                  >
                    {copiedId === "poimen-cellules" ? <Check size={13} /> : <Copy size={13} />}
                    <span>{copiedId === "poimen-cellules" ? "Copié" : "Copier"}</span>
                  </button>
                  <a
                    href={cellulesUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={styles.iconBtn}
                    title="Ouvrir"
                  >
                    <ExternalLink size={14} />
                  </a>
                </div>
              </div>

              {/* Editable custom church links */}
              {canManage ? (
                customLinks.map((item, idx) => {
                  const cleanUrl = normalizeUsefulUrl(item.url);
                  const rowKey = `custom-${item.id}`;
                  const isChecked = Boolean(cleanUrl) && selectedIds.includes(rowKey);
                  return (
                    <div
                      key={item.id}
                      className={`${styles.customRow} ${isChecked ? styles.linkRowSelected : ""}`}
                    >
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={isChecked}
                        aria-label={`Inclure ${item.label || "ce lien"}`}
                        disabled={!cleanUrl || !item.label.trim()}
                        className={`${styles.checkboxBtn} ${isChecked ? styles.checkboxBtnChecked : ""}`}
                        style={{ marginTop: 7 }}
                        onClick={() => toggleSelect(rowKey)}
                      >
                        {isChecked && <Check size={13} strokeWidth={3} />}
                      </button>

                      <div className={styles.customFields}>
                        <input
                          type="text"
                          value={item.label}
                          onChange={e => handleUpdateCustomRow(idx, { label: e.target.value })}
                          placeholder="Nom du lien"
                          aria-label="Nom du lien"
                          className={styles.textInput}
                        />
                        <input
                          type="url"
                          value={item.url}
                          onChange={e => handleUpdateCustomRow(idx, { url: e.target.value })}
                          onBlur={() => {
                            const normalized = normalizeUsefulUrl(item.url);
                            if (normalized && normalized !== item.url) {
                              handleUpdateCustomRow(idx, { url: normalized });
                            }
                          }}
                          placeholder="https://..."
                          aria-label={`URL pour ${item.label || "ce lien"}`}
                          className={styles.textInput}
                        />
                      </div>

                      <div className={styles.rowActions}>
                        <button
                          type="button"
                          className={`${styles.audienceBtn} ${item.audience === "team" ? styles.audienceBtnTeam : ""}`}
                          title="Changer le public cible"
                          onClick={() =>
                            handleUpdateCustomRow(idx, {
                              audience: item.audience === "guests" ? "team" : "guests",
                            })
                          }
                        >
                          {item.audience === "team" ? "Équipe" : "Invités"}
                        </button>
                        <button
                          type="button"
                          className={styles.iconBtn}
                          disabled={!cleanUrl}
                          title="Copier le lien"
                          onClick={() => void handleCopyText(rowKey, cleanUrl)}
                        >
                          {copiedId === rowKey ? <Check size={14} /> : <Copy size={14} />}
                        </button>
                        <button
                          type="button"
                          className={`${styles.iconBtn} ${styles.iconBtnDanger}`}
                          title="Supprimer ce lien"
                          onClick={() => handleRemoveCustomRow(idx)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })
              ) : (
                customLinks
                  .filter(item => Boolean(normalizeUsefulUrl(item.url)))
                  .map(item => {
                    const cleanUrl = normalizeUsefulUrl(item.url);
                    const rowKey = `custom-${item.id}`;
                    const isChecked = selectedIds.includes(rowKey);
                    return (
                      <div key={item.id} className={`${styles.linkRow} ${isChecked ? styles.linkRowSelected : ""}`}>
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={isChecked}
                          aria-label={`Inclure ${item.label}`}
                          className={`${styles.checkboxBtn} ${isChecked ? styles.checkboxBtnChecked : ""}`}
                          onClick={() => toggleSelect(rowKey)}
                        >
                          {isChecked && <Check size={13} strokeWidth={3} />}
                        </button>
                        <div className={styles.linkMeta}>
                          <div className={styles.linkTitleRow}>
                            <span className={styles.linkLabel}>{item.label}</span>
                            <span className={styles.audienceTag}>
                              {item.audience === "team" ? "Équipe" : "Invités"}
                            </span>
                          </div>
                          <span className={styles.linkUrl}>{cleanUrl}</span>
                        </div>
                        <div className={styles.rowActions}>
                          <button
                            type="button"
                            className={styles.copyBtn}
                            onClick={() => void handleCopyText(rowKey, cleanUrl)}
                          >
                            {copiedId === rowKey ? <Check size={13} /> : <Copy size={13} />}
                            <span>{copiedId === rowKey ? "Copié" : "Copier"}</span>
                          </button>
                          <a
                            href={cleanUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={styles.iconBtn}
                            title="Ouvrir"
                          >
                            <ExternalLink size={14} />
                          </a>
                        </div>
                      </div>
                    );
                  })
              )}
            </div>

            {canManage && (
              <div className={styles.customFooter}>
                <button type="button" className={styles.secondaryBtn} onClick={handleAddCustomRow}>
                  <Plus size={14} aria-hidden="true" />
                  <span>Ajouter un lien</span>
                </button>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  disabled={savingCustom || !dirtyCustom}
                  onClick={() => void handleSaveCustomLinks()}
                >
                  {savingCustom ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} aria-hidden="true" />}
                  <span>{savingCustom ? "Enregistrement…" : dirtyCustom ? "Enregistrer les liens" : "Enregistré"}</span>
                </button>
              </div>
            )}
          </section>

          {/* CARD 2: Permanent Team Portals (PIN + Cut/Restore Access) */}
          <section className={styles.card} aria-labelledby="section-team-portals">
            <div className={styles.cardHeader}>
              <div className={styles.cardTitleGroup}>
                <span className={styles.cardIcon}><ShieldCheck size={17} aria-hidden="true" /></span>
                <div>
                  <h2 id="section-team-portals">Portails équipe permanents</h2>
                  <small>L’adresse reste fixe · changez uniquement le code PIN ou coupez l’accès</small>
                </div>
              </div>
            </div>

            {/* Suivi terrain (/s) */}
            <div className={styles.portalBox}>
              <div className={styles.portalHeader}>
                <div className={styles.portalTitle}>
                  <KeyRound size={15} aria-hidden="true" />
                  <span>Suivi terrain</span>
                </div>
                {!followup.exists ? (
                  <span className={`${styles.statusBadge} ${styles.statusNone}`}>Non activé</span>
                ) : followup.active ? (
                  <span className={`${styles.statusBadge} ${styles.statusActive}`}>
                    <Check size={12} /> Actif
                  </span>
                ) : (
                  <span className={`${styles.statusBadge} ${styles.statusPaused}`}>
                    <Lock size={12} /> Accès coupé
                  </span>
                )}
              </div>

              {followupUrl && (
                <div className={`${styles.linkRow} ${selectedIds.includes("poimen-followup") ? styles.linkRowSelected : ""}`}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={selectedIds.includes("poimen-followup")}
                    aria-label="Inclure Suivi terrain"
                    disabled={!followup.active}
                    className={`${styles.checkboxBtn} ${selectedIds.includes("poimen-followup") ? styles.checkboxBtnChecked : ""}`}
                    onClick={() => toggleSelect("poimen-followup")}
                  >
                    {selectedIds.includes("poimen-followup") && <Check size={13} strokeWidth={3} />}
                  </button>
                  <div className={styles.linkMeta}>
                    <span className={styles.linkLabel}>Espace suivi conseillers</span>
                    <span className={styles.linkUrl}>{followupUrl}</span>
                  </div>
                  <div className={styles.rowActions}>
                    <button
                      type="button"
                      className={styles.copyBtn}
                      onClick={() => void handleCopyText("poimen-followup", followupUrl)}
                    >
                      {copiedId === "poimen-followup" ? <Check size={13} /> : <Copy size={13} />}
                      <span>{copiedId === "poimen-followup" ? "Copié" : "Copier"}</span>
                    </button>
                    <a
                      href={followupUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={styles.iconBtn}
                      title="Ouvrir"
                    >
                      <ExternalLink size={14} />
                    </a>
                  </div>
                </div>
              )}

              {canManage && followup.exists && !followupUrl && (
                <div className={styles.legacyNotice}>
                  <span>Lien créé avant le mode permanent : initialisez-le une fois pour le rendre fixe.</span>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    disabled={followupBusy || !/^\d{4}$/.test(followupPinDraft)}
                    onClick={() => void handleFollowupPinSave(true)}
                  >
                    Initialiser
                  </button>
                </div>
              )}

              {canManage && (
                <div className={styles.portalControls}>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    value={followupPinDraft}
                    onChange={e => setFollowupPinDraft(e.target.value.replace(/\D/g, "").slice(0, 4))}
                    aria-label="Code PIN Suivi terrain"
                    placeholder="4829"
                    className={styles.pinInput}
                  />
                  <button
                    type="button"
                    className={followup.exists ? styles.secondaryBtn : styles.primaryBtn}
                    disabled={followupBusy || !/^\d{4}$/.test(followupPinDraft)}
                    onClick={() => void handleFollowupPinSave(false)}
                  >
                    {followupBusy ? <Loader2 size={13} className="animate-spin" /> : <KeyRound size={13} />}
                    <span>{followup.exists ? "Changer le PIN" : "Activer le lien"}</span>
                  </button>
                  {followup.exists && (
                    followup.active ? (
                      <button
                        type="button"
                        className={styles.dangerBtn}
                        disabled={followupBusy}
                        onClick={() => void handleFollowupToggleAccess(false)}
                      >
                        <Lock size={13} />
                        <span>Couper</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        className={styles.primaryBtn}
                        disabled={followupBusy}
                        onClick={() => void handleFollowupToggleAccess(true)}
                      >
                        <Unlock size={13} />
                        <span>Rétablir</span>
                      </button>
                    )
                  )}
                  {followupSavedPin && (
                    <span className={styles.pinHint}>
                      PIN actuel : <strong>{followupSavedPin}</strong>
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Service & Culte (/p) */}
            <div className={styles.portalBox}>
              <div className={styles.portalHeader}>
                <div className={styles.portalTitle}>
                  <Calendar size={15} aria-hidden="true" />
                  <span>Service &amp; Culte</span>
                </div>
                {!service.exists ? (
                  <span className={`${styles.statusBadge} ${styles.statusNone}`}>Non activé</span>
                ) : service.active ? (
                  <span className={`${styles.statusBadge} ${styles.statusActive}`}>
                    <Check size={12} /> Actif
                  </span>
                ) : (
                  <span className={`${styles.statusBadge} ${styles.statusPaused}`}>
                    <Lock size={12} /> Accès coupé
                  </span>
                )}
              </div>

              {servicePlanningUrl && (
                <div className={styles.linkList}>
                  {[
                    { id: "poimen-planning", label: "Planning du mois", url: servicePlanningUrl },
                    { id: "poimen-positions", label: "Positionnement au culte", url: servicePosUrl },
                    { id: "poimen-cr-culte", label: "CR du culte", url: serviceCrUrl },
                  ].map(entry => {
                    const checked = selectedIds.includes(entry.id);
                    return (
                      <div key={entry.id} className={`${styles.linkRow} ${checked ? styles.linkRowSelected : ""}`}>
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={checked}
                          aria-label={`Inclure ${entry.label}`}
                          disabled={!service.active}
                          className={`${styles.checkboxBtn} ${checked ? styles.checkboxBtnChecked : ""}`}
                          onClick={() => toggleSelect(entry.id)}
                        >
                          {checked && <Check size={13} strokeWidth={3} />}
                        </button>
                        <div className={styles.linkMeta}>
                          <span className={styles.linkLabel}>{entry.label}</span>
                          <span className={styles.linkUrl}>{entry.url}</span>
                        </div>
                        <div className={styles.rowActions}>
                          <button
                            type="button"
                            className={styles.copyBtn}
                            onClick={() => void handleCopyText(entry.id, entry.url)}
                          >
                            {copiedId === entry.id ? <Check size={13} /> : <Copy size={13} />}
                            <span>{copiedId === entry.id ? "Copié" : "Copier"}</span>
                          </button>
                          <a
                            href={entry.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={styles.iconBtn}
                            title="Ouvrir"
                          >
                            <ExternalLink size={14} />
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {canManage && service.exists && !servicePlanningUrl && (
                <div className={styles.legacyNotice}>
                  <span>Lien créé avant le mode permanent : initialisez-le une fois pour le rendre fixe.</span>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    disabled={serviceBusy || !/^\d{4}$/.test(servicePinDraft)}
                    onClick={() => void handleServicePinSave(true)}
                  >
                    Initialiser
                  </button>
                </div>
              )}

              {canManage && (
                <div className={styles.portalControls}>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    value={servicePinDraft}
                    onChange={e => setServicePinDraft(e.target.value.replace(/\D/g, "").slice(0, 4))}
                    aria-label="Code PIN Service et Culte"
                    placeholder="4829"
                    className={styles.pinInput}
                  />
                  <button
                    type="button"
                    className={service.exists ? styles.secondaryBtn : styles.primaryBtn}
                    disabled={serviceBusy || !/^\d{4}$/.test(servicePinDraft)}
                    onClick={() => void handleServicePinSave(false)}
                  >
                    {serviceBusy ? <Loader2 size={13} className="animate-spin" /> : <KeyRound size={13} />}
                    <span>{service.exists ? "Changer le PIN" : "Activer le lien"}</span>
                  </button>
                  {service.exists && (
                    service.active ? (
                      <button
                        type="button"
                        className={styles.dangerBtn}
                        disabled={serviceBusy}
                        onClick={() => void handleServiceToggleAccess(false)}
                      >
                        <Lock size={13} />
                        <span>Couper</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        className={styles.primaryBtn}
                        disabled={serviceBusy}
                        onClick={() => void handleServiceToggleAccess(true)}
                      >
                        <Unlock size={13} />
                        <span>Rétablir</span>
                      </button>
                    )
                  )}
                  {serviceSavedPin && (
                    <span className={styles.pinHint}>
                      PIN actuel : <strong>{serviceSavedPin}</strong>
                    </span>
                  )}
                </div>
              )}
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN: WhatsApp Composer */}
        <aside className={styles.composerColumn} aria-labelledby="section-whatsapp-composer">
          <section className={styles.card}>
            <div className={styles.cardHeader}>
              <div className={styles.cardTitleGroup}>
                <span className={styles.cardIcon}><Link2 size={17} aria-hidden="true" /></span>
                <div>
                  <h2 id="section-whatsapp-composer">Message WhatsApp</h2>
                  <small>Prêt à copier ou envoyer</small>
                </div>
              </div>
              <span className={styles.countPill}>
                {selectedShareableLinks.length} {selectedShareableLinks.length > 1 ? "liens" : "lien"}
              </span>
            </div>

            <div className={styles.presetRow} role="group" aria-label="Sélection rapide">
              <button
                type="button"
                className={`${styles.presetBtn} ${presetMode === "guests" ? styles.presetBtnActive : ""}`}
                onClick={() => applyPreset("guests")}
              >
                Pack Invités
              </button>
              <button
                type="button"
                className={`${styles.presetBtn} ${presetMode === "team" ? styles.presetBtnActive : ""}`}
                onClick={() => applyPreset("team")}
              >
                Pack Équipe
              </button>
              <button
                type="button"
                className={`${styles.presetBtn} ${presetMode === "all" ? styles.presetBtnActive : ""}`}
                onClick={() => applyPreset("all")}
              >
                Tout
              </button>
            </div>

            <div className={styles.composerMetaGrid}>
              <label className={styles.fieldLabel}>
                Titre
                <input
                  type="text"
                  value={messageHeading}
                  onChange={e => setMessageHeading(e.target.value)}
                  className={styles.textInput}
                  placeholder="LIENS UTILES"
                />
              </label>
              <label className={styles.fieldLabel}>
                Signature
                <input
                  type="text"
                  value={messageClosing}
                  onChange={e => setMessageClosing(e.target.value)}
                  className={styles.textInput}
                  placeholder="Optionnel"
                />
              </label>
            </div>

            {hasSelectedPinLinkWithKnownPin && (
              <label className={styles.togglePinRow}>
                <span>Inclure le code PIN sous les liens équipe</span>
                <input
                  type="checkbox"
                  checked={includeKnownPins}
                  onChange={e => setIncludeKnownPins(e.target.checked)}
                />
              </label>
            )}

            {whatsappMessage ? (
              <div className={styles.previewBox} aria-label="Aperçu du message WhatsApp">
                {whatsappMessage}
              </div>
            ) : (
              <div className={styles.emptyPreview}>
                Cochez au moins un lien renseigné à gauche pour générer le message WhatsApp.
              </div>
            )}

            <div className={styles.composerActions}>
              <button
                type="button"
                className={styles.whatsappBtn}
                disabled={!whatsappMessage}
                onClick={() => {
                  window.open(`https://wa.me/?text=${encodeURIComponent(whatsappMessage)}`, "_blank", "noopener,noreferrer");
                }}
              >
                <MessageCircle size={15} aria-hidden="true" />
                <span>WhatsApp</span>
              </button>
              <button
                type="button"
                className={styles.primaryBtn}
                disabled={!whatsappMessage}
                onClick={() => void handleCopyText("whatsapp-message", whatsappMessage, "Message WhatsApp copié.")}
              >
                {copiedId === "whatsapp-message" ? <Check size={15} /> : <Copy size={15} />}
                <span>{copiedId === "whatsapp-message" ? "Copié" : "Copier le message"}</span>
              </button>
            </div>

            <p className={styles.helperText}>
              Les lignes sans URL sont ignorées automatiquement pour éviter tout lien vide dans WhatsApp.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
