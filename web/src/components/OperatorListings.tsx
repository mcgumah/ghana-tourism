"use client";

import { useState, type FormEvent } from "react";
import { api, ApiError } from "@/lib/api-client";
import {
  listingKindLabels,
  REGIONS,
  type ListingBlock,
  type ListingKind,
  type OwnListing,
} from "@/lib/operators";

const message = (e: unknown) =>
  e instanceof ApiError ? e.message : "Something went wrong. Please try again.";

const KINDS = Object.keys(listingKindLabels) as ListingKind[];

/**
 * A bare list of the operator's listings with publish and unpublish. Enough to show who may
 * list; the full editor with photos, prices and availability comes in M3.
 */
export function OperatorListings({
  initialListings,
  block,
  defaultRegion,
}: {
  initialListings: OwnListing[];
  block: ListingBlock | null;
  defaultRegion: string;
}) {
  const [listings, setListings] = useState(initialListings);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setBusy(true);
    setStatus(null);
    try {
      const result = await api<{ listing: OwnListing }>("/operator/listings", {
        method: "POST",
        body: {
          kind: form.get("kind"),
          title: form.get("title"),
          description: form.get("description"),
          region: form.get("region"),
          location: form.get("location"),
        },
      });
      setListings((list) => [result.listing, ...list]);
      formElement.reset();
      setStatus("Draft saved.");
    } catch (e) {
      setStatus(message(e));
    } finally {
      setBusy(false);
    }
  }

  async function change(listing: OwnListing, action: "publish" | "unpublish") {
    setStatus(null);
    try {
      const result = await api<{ listing: OwnListing }>(
        `/operator/listings/${listing.id}/${action}`,
        { method: "POST" },
      );
      setListings((list) => list.map((l) => (l.id === listing.id ? result.listing : l)));
      setStatus(action === "publish" ? `“${listing.title}” is published.` : "Unpublished.");
    } catch (e) {
      setStatus(message(e));
    }
  }

  return (
    <section aria-labelledby="listings-heading">
      <h2 id="listings-heading">Listings</h2>
      {block && <p className="notice notice--warn">{block.message}</p>}
      <p role="status" className="hint">
        {status}
      </p>

      {listings.length === 0 ? (
        <p>No listings yet.</p>
      ) : (
        <ul className="doc-list">
          {listings.map((listing) => (
            <li key={listing.id} className="doc-list__item">
              <div>
                <p className="doc-list__title">{listing.title}</p>
                <p className="hint">
                  {listingKindLabels[listing.kind]} · {listing.location}, {listing.region} ·{" "}
                  {listing.visible
                    ? "Visible to visitors"
                    : listing.status === "published"
                      ? "Published, but hidden while your business cannot list"
                      : "Draft"}
                </p>
              </div>
              {listing.status === "published" ? (
                <button
                  type="button"
                  className="button-quiet"
                  onClick={() => void change(listing, "unpublish")}
                >
                  Unpublish
                </button>
              ) : (
                <button
                  type="button"
                  disabled={block !== null}
                  onClick={() => void change(listing, "publish")}
                >
                  Publish
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      <details className="add-listing">
        <summary>Add a listing</summary>
        <form onSubmit={create} className="inline-form">
          <label htmlFor="listing-kind">Kind</label>
          <select id="listing-kind" name="kind" defaultValue="room">
            {KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {listingKindLabels[kind]}
              </option>
            ))}
          </select>
          <label htmlFor="listing-title">Title</label>
          <input id="listing-title" name="title" required minLength={3} maxLength={120} />
          <label htmlFor="listing-description">Description</label>
          <textarea
            id="listing-description"
            name="description"
            required
            minLength={10}
            maxLength={5000}
            rows={4}
          />
          <label htmlFor="listing-region">Region</label>
          <select id="listing-region" name="region" defaultValue={defaultRegion}>
            {REGIONS.map((region) => (
              <option key={region} value={region}>
                {region}
              </option>
            ))}
          </select>
          <label htmlFor="listing-location">Town or area</label>
          <input id="listing-location" name="location" required minLength={2} maxLength={200} />
          <button type="submit" disabled={busy}>
            Save draft
          </button>
        </form>
      </details>
    </section>
  );
}
