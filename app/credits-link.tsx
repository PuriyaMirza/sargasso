"use client";

// "All credits": scrolls to the footer without touching the address. A plain
// #credits-title link would replace the map's shareable #map=… view in the URL.
export default function CreditsLink() {
  return (
    <button
      type="button"
      className="link-button"
      onClick={() => document.getElementById("credits-title")?.scrollIntoView({ behavior: "smooth", block: "start" })}
    >
      All credits
    </button>
  );
}
