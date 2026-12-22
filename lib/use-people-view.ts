"use client";
import { useCallback, useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

export function usePeopleView<T extends { id: string }>(people: T[]) {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const paramsString = params.toString();

  const update = useCallback(
    (key: string, value?: string) => {
      const next = new URLSearchParams(paramsString);
      const current = next.get(key);
      if (value) {
        if (current === value) return;
        next.set(key, value);
      } else {
        if (current === null) return;
        next.delete(key);
      }
      router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
    },
    [paramsString, pathname, router]
  );

  const openPerson = useCallback((id: string) => update("person", id), [update]);
  const closePerson = useCallback(() => update("person"), [update]);
  const clearFilter = useCallback(() => update("view"), [update]);
  const acknowledgeCreate = useCallback(() => update("new"), [update]);

  const requestedId = params.get("person");
  const rawView = params.get("view") || "";
  const filter = ["contact", "unassigned"].includes(rawView) ? rawView : null;
  const createRequested = params.get("new") === "1";

  const selected = useMemo(
    () => people.find(person => person.id === requestedId),
    [people, requestedId]
  );

  return {
    selected,
    requestedId,
    openPerson,
    closePerson,
    filter,
    clearFilter,
    createRequested,
    acknowledgeCreate,
  };
}
