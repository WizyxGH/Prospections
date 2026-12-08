import { applyProfileExclusions, deduplicateOffers, filterOffersByAlert } from "../frontend/src/lib/radar.ts";

let input = "";
for await (const chunk of process.stdin) input += chunk;

const { offers, alerts, profile } = JSON.parse(input);
const matched = [];
const seenUrls = new Set();
for (const alert of alerts) {
  const perAlert = applyProfileExclusions(deduplicateOffers(filterOffersByAlert(offers, alert, profile || null)), profile || null);
  for (const offer of perAlert) {
    if (!seenUrls.has(offer.url)) {
      seenUrls.add(offer.url);
      matched.push(offer);
    }
  }
}

const deduped = deduplicateOffers(matched);
process.stdout.write(JSON.stringify(deduped.map((o) => o.url)));
