"use client";

import React, { useState, useRef, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Check, Search, X } from "lucide-react";
import styles from "./CustomSelect.module.css";

export interface CustomSelectOption {
  value: string;
  label: string;
  sublabel?: string;
  badge?: string;
}

export interface CustomSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: CustomSelectOption[];
  placeholder?: string;
  icon?: React.ReactNode;
  searchable?: boolean;
  disabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
  ariaLabel?: string;
  messages?: { search: string; clearSearch: string; noResults: string };
  size?: "sm" | "md";
}

export default function CustomSelect({
  value,
  onChange,
  options,
  placeholder = "Sélectionner…",
  icon,
  searchable,
  disabled = false,
  className,
  style,
  ariaLabel,
  messages = { search: "Rechercher…", clearSearch: "Effacer la recherche", noResults: "Aucun résultat" },
  size = "md",
}: CustomSelectProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [isMobile, setIsMobile] = useState(false);
  const [dropdownPos, setDropdownPos] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    width: number;
    maxHeight: number;
    placement: "down" | "up";
  }>({
    left: 0,
    width: 0,
    maxHeight: 320,
    placement: "down",
  });
  const wrapperRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Detect mobile viewport for bottom sheet rendering
  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(window.innerWidth <= 768);
    };
    checkMobile();
    window.addEventListener("resize", checkMobile);
    return () => window.removeEventListener("resize", checkMobile);
  }, []);

  // Calculate dropdown positioning relative to trigger with smart upward flipping
  const updatePosition = () => {
    if (wrapperRef.current && !isMobile) {
      const rect = wrapperRef.current.getBoundingClientRect();

      // If the trigger has scrolled completely offscreen, close it
      if (rect.bottom < -40 || rect.top > window.innerHeight + 40) {
        setOpen(false);
        return;
      }

      // Ensure minimum comfortable width for names and search
      const minW = Math.max(rect.width, size === "sm" ? 220 : 250);
      let left = rect.left;
      if (left + minW > window.innerWidth - 12) {
        const rightAligned = rect.right - minW;
        left = rightAligned >= 12 ? rightAligned : window.innerWidth - minW - 12;
      }
      left = Math.max(12, left);

      const spaceBelow = window.innerHeight - rect.bottom - 12;
      const spaceAbove = rect.top - 12;
      // Open upwards if not enough space below AND there is more room above
      const openUpward = spaceBelow < 260 && spaceAbove > spaceBelow;
      const availableSpace = openUpward ? spaceAbove : spaceBelow;
      const maxHeight = Math.min(320, Math.max(140, availableSpace));

      setDropdownPos({
        top: rect.bottom + 6,
        bottom: window.innerHeight - rect.top + 6,
        left,
        width: minW,
        maxHeight,
        placement: openUpward ? "up" : "down",
      });
    }
  };

  const toggleOpen = () => {
    if (disabled) return;
    if (!open) {
      updatePosition();
    }
    setOpen((prev) => !prev);
  };

  useEffect(() => {
    if (open) {
      updatePosition();
      const handleScrollOrResize = () => updatePosition();
      window.addEventListener("scroll", handleScrollOrResize, true);
      window.addEventListener("resize", handleScrollOrResize);
      return () => {
        window.removeEventListener("scroll", handleScrollOrResize, true);
        window.removeEventListener("resize", handleScrollOrResize);
      };
    }
  }, [open, isMobile]);

  // Handle outside click, touch & escape key
  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };

    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (
        wrapperRef.current &&
        !wrapperRef.current.contains(target) &&
        dropdownRef.current &&
        !dropdownRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
    };
  }, [open]);

  // Find active option
  const selectedOption = useMemo(() => {
    return options.find((opt) => opt.value === value);
  }, [options, value]);

  // Should show search input? (only if explicitly set or if list is large >= 8)
  const shouldShowSearch = searchable !== undefined ? searchable : options.length >= 8;

  // Filtered options based on query
  const filteredOptions = useMemo(() => {
    if (!search.trim()) return options;
    const q = search.toLowerCase().trim();
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.sublabel && opt.sublabel.toLowerCase().includes(q)) ||
        (opt.badge && opt.badge.toLowerCase().includes(q))
    );
  }, [options, search]);

  const handleSelect = (val: string) => {
    onChange(val);
    setOpen(false);
    setSearch("");
  };

  return (
    <div className={`${styles.wrapper} ${className || ""}`} style={style} ref={wrapperRef}>
      {/* Trigger Button */}
      <button
        type="button"
        disabled={disabled}
        onClick={toggleOpen}
        className={`${styles.trigger} ${size === "sm" ? styles.triggerSm : ""} ${open ? styles.triggerActive : ""}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel || placeholder}
      >
        <div className={styles.triggerContent}>
          {icon && <span className={styles.triggerIcon}>{icon}</span>}
          <span className={`${styles.triggerText} ${!selectedOption ? styles.placeholder : ""}`}>
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </div>
        <ChevronDown size={size === "sm" ? 12 : 16} className={`${styles.chevron} ${open ? styles.chevronOpen : ""}`} />
      </button>

      {/* Popover / Mobile Sheet rendered via Portal to prevent any parent overflow clipping */}
      {open && typeof document !== "undefined" && createPortal(
        <>
          {/* Backdrop for mobile */}
          {isMobile && <div className={styles.backdrop} onClick={() => setOpen(false)} />}

          <div
            ref={dropdownRef}
            className={`${styles.dropdown} ${size === "sm" ? styles.dropdownSm : ""} ${dropdownPos.placement === "up" ? styles.dropdownUp : ""} ${isMobile ? styles.dropdownMobile : ""}`}
            style={!isMobile ? {
              position: "fixed",
              left: dropdownPos.left,
              right: "auto",
              width: dropdownPos.width,
              maxHeight: dropdownPos.maxHeight,
              zIndex: 99999,
              ...(dropdownPos.placement === "up"
                ? { bottom: dropdownPos.bottom, top: "auto" }
                : { top: dropdownPos.top, bottom: "auto" }),
            } : { zIndex: 99999 }}
            role="listbox"
          >
            {isMobile && <div className={styles.dragHandle} />}

            {/* Search Input */}
            {shouldShowSearch && (
              <div className={styles.searchHeader}>
                <div className={styles.searchBoxWrapper}>
                  <Search size={16} className={styles.searchIcon} />
                  <input
                    ref={searchInputRef}
                    type="text"
                    placeholder={messages.search}
                    aria-label={messages.search}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className={styles.searchInput}
                    autoComplete="off"
                    spellCheck={false}
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch("")}
                      className={styles.clearSearch}
                      aria-label={messages.clearSearch}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* List of Options */}
            <div className={styles.optionsList}>
              {filteredOptions.length === 0 ? (
                <div className={styles.noResults}>{messages.noResults}</div>
              ) : (
                filteredOptions.map((opt) => {
                  const isSelected = opt.value === value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => handleSelect(opt.value)}
                      className={`${styles.optionItem} ${size === "sm" ? styles.optionItemSm : ""} ${isSelected ? styles.optionItemActive : ""}`}
                    >
                      <div className={styles.optionContent}>
                        <span className={styles.optionLabel}>{opt.label}</span>
                        {opt.sublabel && (
                          <span className={styles.optionSublabel}>{opt.sublabel}</span>
                        )}
                      </div>
                      {opt.badge && <span className={styles.optionBadge}>{opt.badge}</span>}
                      {isSelected && <Check size={16} className={styles.checkIcon} />}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </>,
        document.body
      )}
    </div>
  );
}
