// Writes src/app/map.json: a simplified outline of Europe plus projected city positions.
import fs from 'node:fs';
import { geoConicConformal, geoPath } from 'd3-geo';
import { feature, mesh } from 'topojson-client';
const world = JSON.parse(fs.readFileSync('node_modules/world-atlas/countries-50m.json', 'utf8'));
const W = 640, H = 520;
const box = { type: 'MultiPoint', coordinates: [[-5, 41], [20, 41], [-3, 59], [19, 59]] };
const proj = geoConicConformal().rotate([-9, 0]).parallels([42, 58]).fitExtent([[24, 16], [W - 24, H - 16]], box).clipExtent([[0, 0], [W, H]]);
const path = geoPath(proj).digits(1);
const cities = { Utrecht: [5.12, 52.09], Cologne: [6.96, 50.94], Brno: [16.61, 49.2], Vienna: [16.37, 48.21], Munich: [11.58, 48.14], Leipzig: [12.37, 51.34], Gothenburg: [11.97, 57.71], Nantes: [-1.55, 47.22], Antwerp: [4.4, 51.22], Zaragoza: [-0.88, 41.65], Bordeaux: [-0.58, 44.84], Verona: [10.99, 45.44], Lyon: [4.84, 45.76], Eindhoven: [5.47, 51.44], Dresden: [13.74, 51.05], Aarhus: [10.2, 56.16], Hamburg: [9.99, 53.55], Zurich: [8.54, 47.37], Rotterdam: [4.48, 51.92], Milan: [9.19, 45.46], Brussels: [4.35, 50.85], 'Malmö': [13, 55.6] };
fs.mkdirSync('src/app', { recursive: true });
fs.writeFileSync('src/app/map.json', JSON.stringify({ w: W, h: H, land: path(feature(world, world.objects.land)), borders: path(mesh(world, world.objects.countries, (a, b) => a !== b)), cities: Object.fromEntries(Object.entries(cities).map(([k, c]) => [k, proj(c).map((n) => Math.round(n * 10) / 10)])) }));
