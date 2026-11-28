import { filterOffersByAlert } from "../frontend/src/lib/radar.ts";

let input = "";
for await (const chunk of process.stdin) input += chunk;

const { offers, alerts } = JSON.parse(input);
const matchedUrls = new Set();
for (const alert of alerts) {
  for (const offer of filterOffersByAlert(offers, alert)) {
    matchedUrls.add(offer.url);
  }
}

process.stdout.write(JSON.stringify([...matchedUrls]));
