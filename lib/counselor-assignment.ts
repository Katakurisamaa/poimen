interface Assignment {
  assigned_to?: string | null;
  responsible?: string | null;
}

interface Counselor {
  id: string;
  display_name: string;
}

export function legacyCounselorName(responsible?: string | null) {
  const name = responsible?.trim() || "";
  return name.toLocaleLowerCase("fr") === "non assigné" ? "" : name;
}

export function assignedCounselorId(guest: Assignment, counselors: readonly Counselor[]) {
  if (guest.assigned_to) return guest.assigned_to;

  const name = legacyCounselorName(guest.responsible).toLocaleLowerCase("fr");
  if (!name) return null;
  const ids = new Set(counselors.filter(counselor => counselor.display_name?.trim().toLocaleLowerCase("fr") === name).map(counselor => counselor.id));
  return ids.size === 1 ? ids.values().next().value ?? null : null;
}

export function resolveAssignedCounselor(guest: Assignment, counselors: readonly (Counselor & { email: string; phone?: string })[]) {
  const id = assignedCounselorId(guest, counselors);
  const name = legacyCounselorName(guest.responsible);
  return counselors.find(counselor => counselor.id === id)
    ?? (id || name ? { id: id || "", display_name: name || "Conseiller", email: "", phone: "" } : null);
}
