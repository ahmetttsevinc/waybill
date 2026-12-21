// Recorded readings: what the reading step returns for each demo email.
// The public demo has no API key and no server, so it replays these instead of calling a model.
// `npm run record` reads the same emails with the live model and compares the result with this file.

import type { ExtractedRequest, Extraction, Field, Source } from '../engine/types.js';

const f = <T>(value: T, quote: string, source: Source = 'email_body'): Field<T> => ({ value, source, quote });
const none = { value: null, source: null, quote: null };
const OLD: Source = 'quoted_older_message';
const SLIP: Source = 'attachment';

const truck = (p: Partial<ExtractedRequest>): ExtractedRequest => ({
  pickup_address: none, pickup_date: none, pickup_time_window: none, delivery_address: none, delivery_date: none,
  cargo_description: none, pallets: none, weight_kg: none, po_number: none, handling_notes: [], ...p,
});
const reading = (n: number, summary: string, company: string | null, requests: ExtractedRequest[], p: Partial<Extraction> = {}): Extraction => ({
  email_id: `email-${String(n).padStart(2, '0')}`, is_booking_request: true, request_type: 'new_booking', referenced_booking_id: null, summary,
  customer_company_name: company, requests, hazmat_mentions: [], thread_has_conflicting_versions: false, thread_note: null, unclear_points: [], ...p,
});

const list: Extraction[] = [
  reading(1, 'One truck of boxed soap from Utrecht to Cologne', 'Tallow & Birch Soapworks', [truck({
    pickup_address: f('Kanaalweg 112, 3526 KM Utrecht, NL', 'Kanaalweg 112, 3526 KM Utrecht, NL'),
    pickup_date: f('2027-01-13', 'Wednesday 13 January'), pickup_time_window: f('08:00-11:00', '08:00-11:00'),
    delivery_address: f('Aachener Strasse 512, 50933 Cologne, DE', 'Aachener Strasse 512, 50933 Cologne, DE'), delivery_date: f('2027-01-14', 'Thursday 14 January'),
    cargo_description: f('Boxed soap', 'boxed soap'), pallets: f(14, '14 pallets'), weight_kg: f(7900, '7,900 kg gross'),
    po_number: f('TB-20714', 'TB-20714'), handling_notes: [f('Tail lift needed at delivery, no dock', 'the driver needs a tail lift')],
  })]),

  reading(2, 'Two trucks of drinking glasses from Brno, one to Vienna and one to Munich', 'Moravia Glassworks', [
    ['Industriestrasse 88, 1220 Vienna, AT', '2027-01-14', 'arriving 14 January', 10, '10 pallets', 5200, '5,200 kg'],
    ['Landsberger Strasse 301, 80687 Munich, DE', '2027-01-15', 'arriving 15 January', 16, '16 pallets', 8320, '8,320 kg'],
  ].map(([to, date, dq, p, pq, w, wq]) => truck({
    pickup_address: f('Sklenarska 7, 602 00 Brno, CZ', 'Sklenarska 7, 602 00 Brno, CZ'), pickup_date: f('2027-01-14', 'Thursday 14 January'),
    delivery_address: f(to as string, to as string), delivery_date: f(date as string, dq as string),
    cargo_description: f('Drinking glasses', 'drinking glasses'), pallets: f(p as number, pq as string), weight_kg: f(w as number, wq as string),
    handling_notes: [f('Fragile, do not double-stack', 'Please do not double-stack')],
  }))),

  reading(3, 'Reply chain with the final dates for one truck from Leipzig to Gothenburg', 'Nordlicht Fahrradteile', [truck({
    pickup_address: f('Torgauer Strasse 233, 04347 Leipzig, DE', 'Torgauer Strasse 233, 04347 Leipzig, DE'),
    pickup_date: f('2027-01-15', 'Friday 15 January'), pickup_time_window: f('07:00-10:00', '07:00-10:00'),
    delivery_address: f('Exportgatan 40, 422 46 Gothenburg, SE', 'Exportgatan 40, 422 46 Gothenburg, SE'), delivery_date: f('2027-01-18', 'Monday 18 January'),
    cargo_description: f('Bicycle wheels and rims', 'bicycle wheels and rims', OLD), pallets: f(11, '11 pallets', OLD), weight_kg: f(3850, '3,850 kg gross', OLD),
    po_number: f('NF-5582', 'PO NF-5582', OLD),
  })], { thread_has_conflicting_versions: true, thread_note: 'pickup moved from 13 to 14 to 15 January, and delivery moved from Malmö to Gothenburg' }),

  reading(4, 'One truck of e-bikes with fitted batteries from Nantes to Antwerp', 'Cycles Carmin', [truck({
    pickup_address: f('Quai de la Fosse 86, 44100 Nantes, FR', 'Quai de la Fosse 86, 44100 Nantes, FR'), pickup_date: f('2027-01-14', 'on 14 January'),
    delivery_address: f('Noorderlaan 147, 2030 Antwerp, BE', 'Noorderlaan 147, 2030 Antwerp, BE'), delivery_date: f('2027-01-15', 'on 15 January'),
    cargo_description: f('Assembled e-bikes', 'assembled e-bikes'), pallets: f(20, '20 pallets'), weight_kg: f(9400, '9,400 kg gross'),
  })], { hazmat_mentions: ['lithium-ion batteries', 'UN 3171'] }),

  reading(5, 'One truck of preserved peppers from Zaragoza to Bordeaux, with details still to come', 'Conservas Olmeda', [truck({
    pickup_address: f('Calle Miguel Servet 140, 50013 Zaragoza, ES', 'Calle Miguel Servet 140, 50013 Zaragoza, ES'), pickup_date: f('2027-01-13', '13 January'),
    delivery_address: f('Quai de Bacalan 95, 33300 Bordeaux, FR', 'Quai de Bacalan 95, 33300 Bordeaux, FR'),
    cargo_description: f('Preserved peppers', 'preserved peppers'), pallets: f(9, '9 pallets'),
  })], { unclear_points: ['The customer is still waiting for the weight and the delivery day.'] }),

  reading(6, 'One truck of cut marble from Verona to Lyon', 'Marmi Valdora', [truck({
    pickup_address: f('Via Cava 3, 37135 Verona, IT', 'Via Cava 3, 37135 Verona, IT'), pickup_date: f('2027-01-14', '14 January'),
    delivery_address: f('Rue de Gerland 71, 69007 Lyon, FR', 'Rue de Gerland 71, 69007 Lyon, FR'), delivery_date: f('2027-01-15', '15 January'),
    cargo_description: f('Cut marble', 'cut marble'), pallets: f(18, '18 pallets'), weight_kg: f(26800, '26.8 t gross'),
  })]),

  reading(7, 'Urgent truck of water filters from Eindhoven to Dresden', 'Pellucid Water Systems', [truck({
    pickup_address: f('Kastanjelaan 400, 5616 LZ Eindhoven, NL', 'Kastanjelaan 400, 5616 LZ Eindhoven, NL'),
    pickup_date: f('2027-01-12', 'tomorrow, 12 January'), pickup_time_window: f('06:00-09:00', '06:00-09:00'),
    delivery_address: f('Schlossallee 14, 01067 Dresden, DE', 'Schlossallee 14, 01067 Dresden, DE'), delivery_date: f('2027-01-13', '13 January'),
    cargo_description: f('Water filters', 'water filters'), pallets: f(6, '6 pallets'), weight_kg: f(2250, '2,250 kg'),
  })]),

  reading(8, 'Re-sent request for one truck of spruce boards from Aarhus to Hamburg', 'Skovlund Timber', [truck({
    pickup_address: f('Havnegade 41, 8000 Aarhus', 'Havnegade 41, 8000 Aarhus'), pickup_date: f('2027-01-12', '12 January'),
    delivery_address: f('Lagerstr. 28, 20357 Hamburg', 'Lagerstr. 28, 20357 Hamburg'), delivery_date: f('2027-01-13', '13 January'),
    cargo_description: f('Planed spruce boards', 'planed spruce boards'), pallets: f(18, '18 pallets'), weight_kg: f(15300, '15,300 kg'),
  })]),

  reading(9, 'One truck of oak tables from Lyon to Zurich, with quantities on the packing slip', 'Atelier Vauquelin', [truck({
    pickup_address: f('Rue des Tanneurs 19, 69007 Lyon, FR', 'Rue des Tanneurs 19, 69007 Lyon, FR'),
    pickup_date: f('2027-01-14', '14 January'), pickup_time_window: f('13:00-16:00', '13:00-16:00'),
    delivery_address: f('Hardstrasse 201, 8005 Zurich, CH', 'Hardstrasse 201, 8005 Zurich, CH'), delivery_date: f('2027-01-15', '15 January'),
    cargo_description: f('Oak tables', 'oak tables'), pallets: f(12, 'Pallets 12', SLIP), weight_kg: f(6480, 'Gross 6,480 kg', SLIP),
    po_number: f('AV-0932', 'Slip AV-0932', SLIP), handling_notes: [f('Keep upright and dry', 'Keep upright and dry', SLIP)],
  })]),

  reading(10, 'Sales offer for stretch film', null, [], { is_booking_request: false, request_type: 'other' }),

  reading(11, 'Cancel the plywood truck to Malmö on Friday', 'Skovlund Timber', [], { request_type: 'cancellation', referenced_booking_id: 'HB-2027-0035' }),

  reading(12, 'German email for one truck of bicycle saddles from Leipzig to Rotterdam', 'Nordlicht Fahrradteile', [truck({
    pickup_address: f('Torgauer Strasse 233, 04347 Leipzig, DE', 'Torgauer Strasse 233, 04347 Leipzig, DE'),
    pickup_date: f('2027-01-13', '13.01.2027'), pickup_time_window: f('09:00-12:00', '09:00-12:00'),
    delivery_address: f('Waalhavenweg 60, 3089 JH Rotterdam, NL', 'Waalhavenweg 60, 3089 JH Rotterdam, NL'), delivery_date: f('2027-01-14', '14.01.2027'),
    cargo_description: f('Bicycle saddles', 'Fahrradsättel'), pallets: f(13, '13 Paletten'), weight_kg: f(4680, '4.680 kg brutto'),
    handling_notes: [f('Driver to call 30 minutes before arrival', '30 Minuten vor Ankunft telefonisch melden')],
  })]),
];

export const READINGS: Record<string, Extraction> = Object.fromEntries(list.map((r) => [r.email_id, r]));
