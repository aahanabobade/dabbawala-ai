import type { StyleSpecification } from 'maplibre-gl'

type LngLat = [number, number]
export type Point = { x: number; y: number }
export type Size = { width: number; height: number }

// The real Western line, Andheri to Churchgate
export const RAIL: LngLat[] = [
  [72.8464, 19.1197],
  [72.844, 19.0994],
  [72.8417, 19.0817],
  [72.8402, 19.0692],
  [72.8406, 19.0544],
  [72.847, 19.0406],
  [72.8467, 19.0281],
  [72.843, 19.0186],
  [72.8359, 19.0075],
  [72.8301, 18.9955],
  [72.8242, 18.9826],
  [72.8194, 18.9697],
  [72.8162, 18.9633],
  [72.8182, 18.9518],
  [72.8237, 18.9446],
  [72.8272, 18.9353],
]
const ANDHERI = RAIL[0]
const DADAR = RAIL[7]
const CHURCHGATE = RAIL[RAIL.length - 1]

const worldX = (lng: number) => (lng + 180) / 360
const worldY = (lat: number) => {
  const r = (lat * Math.PI) / 180
  return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2
}
const toLng = (x: number) => x * 360 - 180
const toLat = (y: number) =>
  (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI

// Fit Andheri to Churchgate on screen. The same maths as the base map, so the
// tiffins line up with it.
export function makeView({ width, height }: Size) {
  const top = 100
  const bottom = 150
  const left = Math.max(190, width * 0.36)
  const north = worldY(ANDHERI[1])
  const scale = Math.max(200, height - top - bottom) / (worldY(CHURCHGATE[1]) - north)
  const originX = worldX(DADAR[0]) - left / scale
  const originY = north - top / scale

  const project = ([lng, lat]: LngLat): Point => ({
    x: (worldX(lng) - originX) * scale,
    y: (worldY(lat) - originY) * scale,
  })

  return {
    width,
    height,
    zoom: Math.log2(scale / 512),
    center: [
      toLng(originX + width / 2 / scale),
      toLat(originY + height / 2 / scale),
    ] as LngLat,
    rail: RAIL.map(project),
    stations: {
      andheri: project(ANDHERI),
      dadar: project(DADAR),
      churchgate: project(CHURCHGATE),
    },
  }
}
export type View = ReturnType<typeof makeView>

const FONT = ['Noto Sans Regular']

// Real OpenStreetMap data, painted in our own colours
export const STYLE: StyleSpecification = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {
    city: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
  },
  layers: [
    { id: 'land', type: 'background', paint: { 'background-color': '#f6e7c4' } },
    {
      id: 'green', type: 'fill', source: 'city', 'source-layer': 'landcover',
      filter: ['in', ['get', 'class'], ['literal', ['wood', 'grass', 'wetland']]],
      paint: { 'fill-color': '#b9d19a' },
    },
    { id: 'park', type: 'fill', source: 'city', 'source-layer': 'park', paint: { 'fill-color': '#a9c98b' } },
    { id: 'water', type: 'fill', source: 'city', 'source-layer': 'water', paint: { 'fill-color': '#1d8a94' } },
    { id: 'rivers', type: 'line', source: 'city', 'source-layer': 'waterway', paint: { 'line-color': '#1d8a94', 'line-width': 1.5 } },
    {
      id: 'streets', type: 'line', source: 'city', 'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', ['secondary', 'tertiary', 'minor']]],
      paint: { 'line-color': '#ffffff', 'line-width': 1 },
    },
    {
      id: 'roads', type: 'line', source: 'city', 'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary']]],
      paint: { 'line-color': '#f2a93b', 'line-width': 2 },
    },
    {
      id: 'railways', type: 'line', source: 'city', 'source-layer': 'transportation',
      filter: ['==', ['get', 'class'], 'rail'],
      paint: { 'line-color': '#8a7f78', 'line-width': 1.2, 'line-dasharray': [3, 2] },
    },
    {
      id: 'places', type: 'symbol', source: 'city', 'source-layer': 'place',
      filter: ['in', ['get', 'class'], ['literal', ['town', 'suburb', 'quarter']]],
      layout: {
        'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']],
        'text-font': FONT, 'text-size': 12, 'text-padding': 14,
      },
      paint: { 'text-color': '#6b4a35', 'text-halo-color': '#f6e7c4', 'text-halo-width': 1.5 },
    },
  ],
}
