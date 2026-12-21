// The demo world: a fictional haulier (Larkspur Haulage) on the morning of Monday 11 January 2027.
// Every company, person and address contact here is invented. All domains use the reserved .example TLD.

import type { Account, HaulbookBooking, InboxEmail } from '../engine/types.js';

/** The day the rules treat as today. */
export const DISPATCH_DAY = '2027-01-11';

export const ACCOUNTS: Account[] = [
  { account_id: 'HB-A1004', company_name: 'Tallow & Birch Soapworks BV', city: 'Utrecht', country: 'NL', status: 'active', contact_email: 'orders@tallowbirch.example' },
  { account_id: 'HB-A1007', company_name: 'Moravia Glassworks s.r.o.', city: 'Brno', country: 'CZ', status: 'active', contact_email: 'export@moraviaglass.example' },
  { account_id: 'HB-A1011', company_name: 'Nordlicht Fahrradteile GmbH', city: 'Leipzig', country: 'DE', status: 'active', contact_email: 'versand@nordlicht-parts.example' },
  { account_id: 'HB-A1012', company_name: 'Nordlicht Holding GmbH', city: 'Hamburg', country: 'DE', status: 'credit_hold', contact_email: 'finance@nordlicht-holding.example' },
  { account_id: 'HB-A1019', company_name: 'Atelier Vauquelin SARL', city: 'Lyon', country: 'FR', status: 'active', contact_email: 'logistique@vauquelin.example' },
  { account_id: 'HB-A1023', company_name: 'Conservas Olmeda SL', city: 'Zaragoza', country: 'ES', status: 'active', contact_email: 'envios@olmeda.example' },
  { account_id: 'HB-A1028', company_name: 'Pellucid Water Systems BV', city: 'Eindhoven', country: 'NL', status: 'credit_hold', contact_email: 'planning@pellucid.example' },
  { account_id: 'HB-A1033', company_name: 'Cycles Carmin SAS', city: 'Nantes', country: 'FR', status: 'active', contact_email: 'expedition@cyclescarmin.example' },
  { account_id: 'HB-A1036', company_name: 'Skovlund Timber ApS', city: 'Aarhus', country: 'DK', status: 'active', contact_email: 'dispatch@skovlund.example' },
  { account_id: 'HB-A1040', company_name: 'Marmi Valdora Srl', city: 'Verona', country: 'IT', status: 'active', contact_email: 'spedizioni@valdora.example' },
  { account_id: 'HB-A1044', company_name: 'Tallow & Birch Belgium NV', city: 'Ghent', country: 'BE', status: 'inactive', contact_email: 'be@tallowbirch.example' },
];

const SKOVLUND = 'Havnegade 41, 8000 Aarhus, DK';
const TALLOW = 'Kanaalweg 112, 3526 KM Utrecht, NL';
const MORAVIA = 'Sklenarska 7, 602 00 Brno, CZ';

const booked = (n: number, account_id: string, from: string, date: string, to: string, arrive: string, description: string, pallets: number, weight_kg: number, notes = ''): HaulbookBooking => ({
  booking_id: `HB-2027-${String(n).padStart(4, '0')}`, account_id, company_name: ACCOUNTS.find((a) => a.account_id === account_id)!.company_name,
  status: 'confirmed', pickup: { address: from, date }, delivery: { address: to, date: arrive }, cargo: { description, pallets, weight_kg }, notes,
});

/** Trucks already confirmed in Haulbook before the inbox is read. */
export const EXISTING_BOOKINGS: HaulbookBooking[] = [
  booked(31, 'HB-A1036', SKOVLUND, '2027-01-12', 'Lagerstrasse 28, 20357 Hamburg, DE', '2027-01-13', 'Planed spruce boards', 18, 15300, 'Side loading.'),
  booked(32, 'HB-A1019', 'Rue des Tanneurs 19, 69007 Lyon, FR', '2027-01-12', 'Via Torino 52, 20123 Milan, IT', '2027-01-13', 'Oak dining chairs', 9, 2700),
  booked(33, 'HB-A1004', TALLOW, '2027-01-13', 'Rue Haute 210, 1000 Brussels, BE', '2027-01-13', 'Bar soap in cartons', 8, 4400),
  booked(34, 'HB-A1040', 'Via Cava 3, 37135 Verona, IT', '2027-01-14', 'Lindauer Strasse 60, 80339 Munich, DE', '2027-01-15', 'Polished marble slabs', 14, 21800, 'A-frame trailer.'),
  booked(35, 'HB-A1036', SKOVLUND, '2027-01-15', 'Skeppsgatan 12, 211 11 Malmö, SE', '2027-01-15', 'Birch plywood', 12, 9600),
];

const TO = 'dispatch@larkspur.example';
const mail = (n: number, time: string, from: string, subject: string, body: string, attachments: InboxEmail['attachments'] = []): InboxEmail => ({
  id: `email-${String(n).padStart(2, '0')}`, from, to: TO, date: `Mon, 11 Jan 2027 ${time}:00 +0100`, subject, body: body.trim(), attachments,
});

export const INBOX: InboxEmail[] = [
  mail(1, '07:04', 'orders@tallowbirch.example', 'Truck for Wednesday, Utrecht to Cologne', `
Good morning,

We need one truck this week, please.

Collect: Wednesday 13 January, 08:00-11:00
Kanaalweg 112, 3526 KM Utrecht, NL

Deliver: Thursday 14 January
Aachener Strasse 512, 50933 Cologne, DE

Load: 14 pallets of boxed soap, 7,900 kg gross.

There is no dock in Cologne, so the driver needs a tail lift.
Our reference is TB-20714.

Thank you,
Marit Hoekstra
Tallow & Birch Soapworks`),

  mail(2, '07:11', 'export@moraviaglass.example', '2 trucks from Brno on Thursday', `
Hello Larkspur,

Two separate trucks please, both loading Thursday 14 January at our works
(Sklenarska 7, 602 00 Brno, CZ).

First truck
to Industriestrasse 88, 1220 Vienna, AT, arriving 14 January
10 pallets of drinking glasses, 5,200 kg

Second truck
to Landsberger Strasse 301, 80687 Munich, DE, arriving 15 January
16 pallets of drinking glasses, 8,320 kg

All of it is fragile. Please do not double-stack.

Regards,
Tomas Hruby
Moravia Glassworks`),

  mail(3, '07:19', 'versand@nordlicht-parts.example', 'RE: RE: Shipment to Gothenburg', `
Hi all,

Third time lucky. The final version is:

Pickup Friday 15 January, 07:00-10:00, Torgauer Strasse 233, 04347 Leipzig, DE
Delivery Monday 18 January, Exportgatan 40, 422 46 Gothenburg, SE

Everything else stays as it was.

Best,
Jana Reuter
Nordlicht Fahrradteile

> On Fri, 8 Jan 2027 at 16:20, versand@nordlicht-parts.example wrote:
> The customer moved to a new warehouse, so delivery is now Gothenburg and not Malmö.
> Pickup moves to 14 January.
>
> > On Thu, 7 Jan 2027 at 10:02, versand@nordlicht-parts.example wrote:
> > Please plan one truck for us:
> > Pickup 13 January, Torgauer Strasse 233, 04347 Leipzig, DE
> > Delivery 15 January, Industrigatan 5, 212 14 Malmö, SE
> > 11 pallets of bicycle wheels and rims, 3,850 kg gross
> > Please quote PO NF-5582 on the paperwork.`),

  mail(4, '07:26', 'expedition@cyclescarmin.example', 'E-bikes Nantes to Antwerp, 14 January', `
Hello,

Could you take 20 pallets of assembled e-bikes, 9,400 kg gross?

From: Quai de la Fosse 86, 44100 Nantes, FR, on 14 January
To: Noorderlaan 147, 2030 Antwerp, BE, on 15 January

The lithium-ion batteries are fitted to the frames (UN 3171).

Merci,
Luc Tessier
Cycles Carmin`),

  mail(5, '07:33', 'envios@olmeda.example', 'Pickup request Zaragoza to Bordeaux', `
Good morning,

Please arrange a truck for 9 pallets of preserved peppers.

Collection: 13 January, Calle Miguel Servet 140, 50013 Zaragoza, ES
Delivery: Quai de Bacalan 95, 33300 Bordeaux, FR

I am waiting for the warehouse to tell me the weight and which day they can receive it.

Kind regards,
Ana Belmonte
Conservas Olmeda`),

  mail(6, '07:41', 'spedizioni@valdora.example', 'Marble, Verona to Lyon', `
Buongiorno,

One truck please:

Pickup 14 January, Via Cava 3, 37135 Verona, IT
Delivery 15 January, Rue de Gerland 71, 69007 Lyon, FR
18 pallets of cut marble, 26.8 t gross

It all belongs to one order, so we would like it on one truck.

Grazie,
Paolo Zanetti
Marmi Valdora`),

  mail(7, '07:48', 'planning@pellucid.example', 'URGENT: truck needed tomorrow', `
Hi,

This one is really urgent, the hospital is waiting for the filters.

Pickup tomorrow, 12 January, 06:00-09:00, Kastanjelaan 400, 5616 LZ Eindhoven, NL
Delivery 13 January, Schlossallee 14, 01067 Dresden, DE
6 pallets of water filters, 2,250 kg

Please book it straight away. We will sort out the open invoices this week.

Thanks,
Ruben Claes
Pellucid Water Systems`),

  mail(8, '07:55', 'dispatch@skovlund.example', 'FW: Spruce boards to Hamburg', `
Morning,

Not sure if this one reached you last week, so I am sending it again.

Pickup 12 January, Havnegade 41, 8000 Aarhus
Delivery 13 January, Lagerstr. 28, 20357 Hamburg
18 pallets planed spruce boards, 15,300 kg

Mvh
Freja Dam
Skovlund Timber`),

  mail(9, '08:02', 'logistique@vauquelin.example', 'Tables for Zurich, packing slip attached', `
Hello,

We have a load of oak tables for Zurich.

Pickup: 14 January, 13:00-16:00, Rue des Tanneurs 19, 69007 Lyon, FR
Delivery: 15 January, Hardstrasse 201, 8005 Zurich, CH

Pallets and weight are on the attached packing slip.
The oil finish is water-based and non-hazardous.

Bien à vous,
Claire Joubert
Atelier Vauquelin`, [{ name: 'packing-slip-0932.svg', path: '/attachments/packing-slip-0932.svg', mediaType: 'image/svg+xml' }]),

  mail(10, '08:10', 'hello@palletwrap-deals.example', '30% off stretch film until Friday', `
Dear logistics manager,

Our January sale has started. Order 40 rolls or more of stretch film and save 30%.
Free delivery to your warehouse on 15 January.

Reply to this email to order.

The PalletWrap Deals team`),

  mail(11, '08:17', 'dispatch@skovlund.example', 'Please cancel HB-2027-0035', `
Hi,

Our customer in Malmö has postponed. Please cancel the plywood truck on Friday,
booking HB-2027-0035.

Mvh
Freja Dam
Skovlund Timber`),

  mail(12, '08:24', 'versand@nordlicht-parts.example', 'LKW Leipzig nach Rotterdam', `
Guten Morgen,

bitte einen LKW für folgende Sendung einplanen:

Abholung: Mittwoch, 13.01.2027, 09:00-12:00 Uhr
Torgauer Strasse 233, 04347 Leipzig, DE

Lieferung: Donnerstag, 14.01.2027
Waalhavenweg 60, 3089 JH Rotterdam, NL

Ladung: 13 Paletten Fahrradsättel, 4.680 kg brutto
Der Fahrer soll sich 30 Minuten vor Ankunft telefonisch melden.

Viele Grüße
Jana Reuter
Nordlicht Fahrradteile`),
];
