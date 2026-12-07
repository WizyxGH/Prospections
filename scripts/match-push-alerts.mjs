import { deduplicateOffers, filterOffersByAlert } from "../frontend/src/lib/radar.ts";

let input = "";
for await (const chunk of process.stdin) input += chunk;

const { offers, alerts } = JSON.parse(input);
const matched = [];
const seenUrls = new Set();
for (const alert of alerts) {
  for (const offer of filterOffersByAlert(offers, alert)) {
    if (!seenUrls.has(offer.url)) {
      seenUrls.add(offer.url);
      matched.push(offer);
    }
  }
}

const deduped = deduplicateOffers(matched);
process.stdout.write(JSON.stringify(deduped.map((o) => o.url)));
