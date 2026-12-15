import type { Carrier, Port, Supplier, Warehouse, Family } from './types';

type W = Omit<Warehouse, 'kind'>;
export const WAREHOUSES: Warehouse[] = (
  [
    { id: 'WH-CHI', code: 'CHI', name: 'Chicago DC', city: 'Joliet, IL', country: 'United States', lon: -88.08, lat: 41.53, region: 'North America', capacity: 420000, throughputBase: 14500 },
    { id: 'WH-DAL', code: 'DAL', name: 'Dallas DC', city: 'Dallas, TX', country: 'United States', lon: -96.8, lat: 32.78, region: 'North America', capacity: 360000, throughputBase: 12100 },
    { id: 'WH-ATL', code: 'ATL', name: 'Atlanta DC', city: 'Atlanta, GA', country: 'United States', lon: -84.39, lat: 33.75, region: 'North America', capacity: 300000, throughputBase: 10400 },
    { id: 'WH-NWK', code: 'NWK', name: 'Newark DC', city: 'Newark, NJ', country: 'United States', lon: -74.17, lat: 40.73, region: 'North America', capacity: 340000, throughputBase: 11800 },
    { id: 'WH-ONT', code: 'ONT', name: 'Inland Empire DC', city: 'Ontario, CA', country: 'United States', lon: -117.65, lat: 34.06, region: 'North America', capacity: 460000, throughputBase: 15800 },
    { id: 'WH-TOR', code: 'TOR', name: 'Toronto DC', city: 'Mississauga, ON', country: 'Canada', lon: -79.64, lat: 43.59, region: 'North America', capacity: 220000, throughputBase: 7200 },
    { id: 'WH-MEX', code: 'MEX', name: 'Mexico City DC', city: 'Cuautitlán', country: 'Mexico', lon: -99.18, lat: 19.67, region: 'Latin America', capacity: 200000, throughputBase: 6400 },
    { id: 'WH-RTM', code: 'RTM', name: 'Rotterdam Hub', city: 'Rotterdam', country: 'Netherlands', lon: 4.47, lat: 51.92, region: 'Europe', capacity: 380000, throughputBase: 12900 },
    { id: 'WH-DUI', code: 'DUI', name: 'Duisburg DC', city: 'Duisburg', country: 'Germany', lon: 6.76, lat: 51.43, region: 'Europe', capacity: 300000, throughputBase: 10200 },
    { id: 'WH-MAD', code: 'MAD', name: 'Madrid DC', city: 'Getafe', country: 'Spain', lon: -3.73, lat: 40.31, region: 'Europe', capacity: 210000, throughputBase: 6900 },
    { id: 'WH-SIN', code: 'SIN', name: 'Singapore Hub', city: 'Tuas', country: 'Singapore', lon: 103.64, lat: 1.32, region: 'Asia-Pacific', capacity: 280000, throughputBase: 9600 },
    { id: 'WH-SYD', code: 'SYD', name: 'Sydney DC', city: 'Eastern Creek, NSW', country: 'Australia', lon: 150.87, lat: -33.8, region: 'Asia-Pacific', capacity: 180000, throughputBase: 5600 },
  ] as W[]
).map((w) => ({ ...w, capacity: Math.round(w.capacity / 6), kind: 'warehouse' as const }));

type S = Omit<Supplier, 'kind' | 'annualSpend' | 'tier'> & { tier?: 1 | 2 };
const F = (...f: Family[]) => f;
export const SUPPLIERS_BASE: S[] = [
  { id: 'SUP-SZX', name: 'Pearl Delta Components', city: 'Shenzhen', country: 'China', lon: 114.06, lat: 22.54, region: 'Asia-Pacific', families: F('Electronics', 'Consumer'), onTimeBase: 0.86, defectRate: 0.011, leadTimeMean: 38, leadTimeSd: 7, geoRisk: 0.62 },
  { id: 'SUP-SHA', name: 'Huangpu Precision Works', city: 'Shanghai', country: 'China', lon: 121.47, lat: 31.23, region: 'Asia-Pacific', families: F('Industrial', 'Electronics'), onTimeBase: 0.88, defectRate: 0.008, leadTimeMean: 36, leadTimeSd: 6, geoRisk: 0.6 },
  { id: 'SUP-NGB', name: 'Ningbo Coastal Plastics', city: 'Ningbo', country: 'China', lon: 121.55, lat: 29.87, region: 'Asia-Pacific', families: F('Packaging', 'Consumer'), onTimeBase: 0.83, defectRate: 0.017, leadTimeMean: 35, leadTimeSd: 8, geoRisk: 0.6 },
  { id: 'SUP-SZV', name: 'Suzhou Micro Assemblies', city: 'Suzhou', country: 'China', lon: 120.62, lat: 31.3, region: 'Asia-Pacific', families: F('Electronics'), onTimeBase: 0.9, defectRate: 0.006, leadTimeMean: 37, leadTimeSd: 5, geoRisk: 0.6 },
  { id: 'SUP-TPE', name: 'Formosa Silicon Supply', city: 'Hsinchu', country: 'Taiwan', lon: 120.97, lat: 24.8, region: 'Asia-Pacific', families: F('Electronics'), onTimeBase: 0.93, defectRate: 0.004, leadTimeMean: 33, leadTimeSd: 4, geoRisk: 0.7 },
  { id: 'SUP-SEL', name: 'Han River Motors Parts', city: 'Incheon', country: 'South Korea', lon: 126.7, lat: 37.46, region: 'Asia-Pacific', families: F('Automotive', 'Electronics'), onTimeBase: 0.94, defectRate: 0.005, leadTimeMean: 31, leadTimeSd: 4, geoRisk: 0.35 },
  { id: 'SUP-OSA', name: 'Kansai Fine Chemicals', city: 'Osaka', country: 'Japan', lon: 135.5, lat: 34.69, region: 'Asia-Pacific', families: F('Chemicals', 'Industrial'), onTimeBase: 0.95, defectRate: 0.003, leadTimeMean: 32, leadTimeSd: 3, geoRisk: 0.25 },
  { id: 'SUP-SGN', name: 'Saigon Textile & Goods', city: 'Ho Chi Minh City', country: 'Vietnam', lon: 106.63, lat: 10.82, region: 'Asia-Pacific', families: F('Consumer', 'Packaging'), onTimeBase: 0.81, defectRate: 0.021, leadTimeMean: 40, leadTimeSd: 9, geoRisk: 0.45 },
  { id: 'SUP-BKK', name: 'Chao Phraya Industrial', city: 'Bangkok', country: 'Thailand', lon: 100.5, lat: 13.75, region: 'Asia-Pacific', families: F('Automotive', 'Industrial'), onTimeBase: 0.87, defectRate: 0.012, leadTimeMean: 34, leadTimeSd: 6, geoRisk: 0.42 },
  { id: 'SUP-PEN', name: 'Penang Circuitry', city: 'Penang', country: 'Malaysia', lon: 100.33, lat: 5.41, region: 'Asia-Pacific', families: F('Electronics'), onTimeBase: 0.89, defectRate: 0.007, leadTimeMean: 30, leadTimeSd: 5, geoRisk: 0.35 },
  { id: 'SUP-MAA', name: 'Coromandel Castings', city: 'Chennai', country: 'India', lon: 80.27, lat: 13.08, region: 'Asia-Pacific', families: F('Automotive', 'Industrial'), onTimeBase: 0.8, defectRate: 0.019, leadTimeMean: 42, leadTimeSd: 10, geoRisk: 0.48 },
  { id: 'SUP-PNQ', name: 'Deccan Specialty Chem', city: 'Pune', country: 'India', lon: 73.86, lat: 18.52, region: 'Asia-Pacific', families: F('Chemicals'), onTimeBase: 0.82, defectRate: 0.014, leadTimeMean: 39, leadTimeSd: 9, geoRisk: 0.48 },
  { id: 'SUP-MTY', name: 'Sierra Madre Metalworks', city: 'Monterrey', country: 'Mexico', lon: -100.31, lat: 25.67, region: 'Latin America', families: F('Industrial', 'Automotive'), onTimeBase: 0.9, defectRate: 0.009, leadTimeMean: 9, leadTimeSd: 2, geoRisk: 0.4 },
  { id: 'SUP-GDL', name: 'Jalisco Electronics', city: 'Guadalajara', country: 'Mexico', lon: -103.35, lat: 20.66, region: 'Latin America', families: F('Electronics', 'Consumer'), onTimeBase: 0.88, defectRate: 0.01, leadTimeMean: 11, leadTimeSd: 3, geoRisk: 0.42 },
  { id: 'SUP-QRO', name: 'Bajío Auto Systems', city: 'Querétaro', country: 'Mexico', lon: -100.39, lat: 20.59, region: 'Latin America', families: F('Automotive'), onTimeBase: 0.91, defectRate: 0.008, leadTimeMean: 10, leadTimeSd: 2, geoRisk: 0.4 },
  { id: 'SUP-DTW', name: 'Great Lakes Drivetrain', city: 'Detroit', country: 'United States', lon: -83.05, lat: 42.33, region: 'North America', families: F('Automotive', 'Industrial'), onTimeBase: 0.95, defectRate: 0.004, leadTimeMean: 6, leadTimeSd: 1.5, geoRisk: 0.1 },
  { id: 'SUP-CLE', name: 'Cuyahoga Polymers', city: 'Cleveland', country: 'United States', lon: -81.69, lat: 41.5, region: 'North America', families: F('Chemicals', 'Packaging'), onTimeBase: 0.94, defectRate: 0.005, leadTimeMean: 5, leadTimeSd: 1.2, geoRisk: 0.1 },
  { id: 'SUP-CLT', name: 'Piedmont Packaging Co.', city: 'Charlotte', country: 'United States', lon: -80.84, lat: 35.23, region: 'North America', families: F('Packaging', 'Consumer'), onTimeBase: 0.93, defectRate: 0.006, leadTimeMean: 5, leadTimeSd: 1.5, geoRisk: 0.1 },
  { id: 'SUP-STR', name: 'Neckar Antriebstechnik', city: 'Stuttgart', country: 'Germany', lon: 9.18, lat: 48.78, region: 'Europe', families: F('Automotive', 'Industrial'), onTimeBase: 0.96, defectRate: 0.003, leadTimeMean: 7, leadTimeSd: 1.5, geoRisk: 0.12 },
  { id: 'SUP-LYS', name: 'Rhône Chimie Fine', city: 'Lyon', country: 'France', lon: 4.84, lat: 45.76, region: 'Europe', families: F('Chemicals'), onTimeBase: 0.93, defectRate: 0.005, leadTimeMean: 8, leadTimeSd: 2, geoRisk: 0.15 },
  { id: 'SUP-MIL', name: 'Lombardia Meccanica', city: 'Milan', country: 'Italy', lon: 9.19, lat: 45.46, region: 'Europe', families: F('Industrial', 'Consumer'), onTimeBase: 0.9, defectRate: 0.007, leadTimeMean: 9, leadTimeSd: 2.5, geoRisk: 0.2 },
  { id: 'SUP-KTW', name: 'Silesia Steel Forming', city: 'Katowice', country: 'Poland', lon: 19.02, lat: 50.26, region: 'Europe', families: F('Industrial', 'Automotive'), onTimeBase: 0.89, defectRate: 0.01, leadTimeMean: 10, leadTimeSd: 3, geoRisk: 0.25 },
  { id: 'SUP-BTZ', name: 'Marmara Auto Textiles', city: 'Bursa', country: 'Türkiye', lon: 29.06, lat: 40.19, region: 'Europe', families: F('Automotive', 'Consumer'), onTimeBase: 0.84, defectRate: 0.015, leadTimeMean: 14, leadTimeSd: 4, geoRisk: 0.5 },
  { id: 'SUP-OPO', name: 'Atlântico Cork & Pack', city: 'Porto', country: 'Portugal', lon: -8.61, lat: 41.15, region: 'Europe', families: F('Packaging'), onTimeBase: 0.92, defectRate: 0.006, leadTimeMean: 9, leadTimeSd: 2, geoRisk: 0.15 },
  { id: 'SUP-GRU', name: 'Paulista Componentes', city: 'São Paulo', country: 'Brazil', lon: -46.63, lat: -23.55, region: 'Latin America', families: F('Industrial', 'Chemicals'), onTimeBase: 0.82, defectRate: 0.016, leadTimeMean: 28, leadTimeSd: 7, geoRisk: 0.5 },
];

type P = Omit<Port, 'kind'>;
export const PORTS: Port[] = (
  [
    { id: 'PT-SHA', name: 'Port of Shanghai (Yangshan)', city: 'Shanghai', country: 'China', lon: 122.05, lat: 30.62, region: 'Asia-Pacific', dwell: 3 },
    { id: 'PT-YTN', name: 'Yantian Terminal', city: 'Shenzhen', country: 'China', lon: 114.27, lat: 22.57, region: 'Asia-Pacific', dwell: 3 },
    { id: 'PT-KHH', name: 'Port of Kaohsiung', city: 'Kaohsiung', country: 'Taiwan', lon: 120.28, lat: 22.6, region: 'Asia-Pacific', dwell: 2 },
    { id: 'PT-PUS', name: 'Port of Busan', city: 'Busan', country: 'South Korea', lon: 129.04, lat: 35.08, region: 'Asia-Pacific', dwell: 2 },
    { id: 'PT-LCB', name: 'Laem Chabang', city: 'Chonburi', country: 'Thailand', lon: 100.88, lat: 13.08, region: 'Asia-Pacific', dwell: 3 },
    { id: 'PT-SIN', name: 'Port of Singapore', city: 'Singapore', country: 'Singapore', lon: 103.84, lat: 1.26, region: 'Asia-Pacific', dwell: 2 },
    { id: 'PT-NSA', name: 'Nhava Sheva (JNPT)', city: 'Mumbai', country: 'India', lon: 72.95, lat: 18.95, region: 'Asia-Pacific', dwell: 4 },
    { id: 'PT-PSD', name: 'Port Said', city: 'Port Said', country: 'Egypt', lon: 32.3, lat: 31.26, region: 'Europe', dwell: 1 },
    { id: 'PT-RTM', name: 'Port of Rotterdam', city: 'Rotterdam', country: 'Netherlands', lon: 4.05, lat: 51.95, region: 'Europe', dwell: 2 },
    { id: 'PT-VLC', name: 'Port of Valencia', city: 'Valencia', country: 'Spain', lon: -0.32, lat: 39.45, region: 'Europe', dwell: 2 },
    { id: 'PT-LGB', name: 'Port of Long Beach', city: 'Long Beach, CA', country: 'United States', lon: -118.21, lat: 33.75, region: 'North America', dwell: 3 },
    { id: 'PT-SAV', name: 'Port of Savannah', city: 'Savannah, GA', country: 'United States', lon: -81.1, lat: 32.08, region: 'North America', dwell: 2 },
    { id: 'PT-ZLO', name: 'Port of Manzanillo', city: 'Manzanillo', country: 'Mexico', lon: -104.3, lat: 19.05, region: 'Latin America', dwell: 3 },
    { id: 'PT-SSZ', name: 'Port of Santos', city: 'Santos', country: 'Brazil', lon: -46.3, lat: -23.95, region: 'Latin America', dwell: 4 },
    { id: 'PT-BTY', name: 'Port Botany', city: 'Sydney', country: 'Australia', lon: 151.21, lat: -33.97, region: 'Asia-Pacific', dwell: 2 },
  ] as P[]
).map((p) => ({ ...p, kind: 'port' as const }));

export const CARRIERS: Carrier[] = [
  { id: 'CR-BWL', name: 'Bluewater Lines', mode: 'ocean', noise: 0.08, costPerKmUnit: 0.00012 },
  { id: 'CR-PCS', name: 'Pacific Crest Shipping', mode: 'ocean', noise: 0.11, costPerKmUnit: 0.0001 },
  { id: 'CR-NSM', name: 'Northstar Maritime', mode: 'ocean', noise: 0.09, costPerKmUnit: 0.00011 },
  { id: 'CR-CBF', name: 'Cobalt Freight', mode: 'road', noise: 0.1, costPerKmUnit: 0.0011 },
  { id: 'CR-RWH', name: 'Ridgeway Haulage', mode: 'road', noise: 0.14, costPerKmUnit: 0.00095 },
  { id: 'CR-LTL', name: 'Lattice Logistics', mode: 'road', noise: 0.09, costPerKmUnit: 0.00118 },
  { id: 'CR-HRC', name: 'Harbor & Rail Co.', mode: 'rail', noise: 0.12, costPerKmUnit: 0.0006 },
  { id: 'CR-SKB', name: 'Skybridge Air Cargo', mode: 'air', noise: 0.18, costPerKmUnit: 0.0042 },
  { id: 'CR-VLA', name: 'Vela Air Freight', mode: 'air', noise: 0.22, costPerKmUnit: 0.0038 },
];

/** named sea waypoints (not network nodes) used to keep ocean lanes on water */
export const WAYPOINTS = {
  malacca: [98.5, 4.5] as [number, number],
  colombo: [80.2, 5.6] as [number, number],
  babElMandeb: [43.4, 12.5] as [number, number],
  gibraltar: [-5.7, 35.95] as [number, number],
  ushant: [-5.6, 48.6] as [number, number],
  dover: [1.6, 51.0] as [number, number],
  recife: [-34.0, -7.5] as [number, number],
  luzon: [121.5, 20.5] as [number, number],
  capeGoodHope: [18.5, -35.0] as [number, number],
  canaries: [-16.0, 28.0] as [number, number],
  sriLankaS: [81.0, 5.2] as [number, number],
};
