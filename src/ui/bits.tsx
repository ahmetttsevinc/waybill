const PATHS = {
  check: 'M5 12.5l4.5 4.5L19 7.5', cross: 'M6 6l12 12M18 6L6 18', alert: 'M12 7v6M12 16.6v.4', dash: 'M6 12h12',
  arrow: 'M5 12h14M13 6l6 6-6 6', clock: 'M12 7v5l3.5 2', person: 'M12 12a3.6 3.6 0 1 0 0-7.2 3.6 3.6 0 0 0 0 7.2zM5 19.5c.6-3.4 3.4-5 7-5s6.400 1.600 7 5',
  grid: 'M4 4h7v7H4zM13 4h7v4h-7zM13 11h7v9h-7zM4 14h7v6H4z', inbox: 'M4 13l3-8h10l3 8v6H4zM4 13h5l1.500 2.500h3L15 13h5',
  truck: 'M2.500 6.500h12v10h-12zM14.500 10h4l3 3.500v3h-7zM7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17.500 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  list: 'M9 6h11M9 12h11M9 18h11M4.500 6h.01M4.500 12h.01M4.500 18h.01', back: 'M19 12H5M11 6l-6 6 6 6', fold: 'M4 7l8-3 8 3v10l-8 3-8-3zM4 7l8 3 8-3M12 10v10', clip: 'M8 12l6-6a3 3 0 0 1 4.300 4.300l-8 8a4.600 4.600 0 0 1-6.500-6.500l7.500-7.500',
} as const;
export type IconName = keyof typeof PATHS;
export const Icon = ({ name, size = 20 }: { name: IconName; size?: number }) => (
  <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>
);
export const Logo = () => <span className="logo"><img src="/favicon.svg" width="34" height="34" alt="" />Waybill</span>;
