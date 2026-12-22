import type { ReactNode } from 'react';

/** Structure silhouettes, keyed by structure id. Same 64x32 box, ground line y 29 and opacity rules as HardwareIcon. */
export const STRUCTURE_SHAPES: Readonly<Record<string, ReactNode>> = {
  construction_yard: (
    <>
      <path fillRule="evenodd" d="M33 29V17.4l13-5.8 13 5.8V29ZM38.6 19.6V29h14.8v-9.4Z" />
      <path d="M38.6 19.6h14.8v1.6H38.6ZM38.6 22.2h14.8v1.6H38.6Z" opacity="0.6" />
      <path fillRule="evenodd" d="M15.6 7.4h5V29h-5ZM19.4 9.4v3.2l-2.6-3.2ZM16.8 11.4l2.6 3.2h-2.6ZM19.4 16v3.2L16.8 16ZM16.8 18l2.6 3.2h-2.6ZM19.4 22.6v3.2l-2.6-3.2Z" />
      <path d="M4.4 5.2H49v2.4H4.4ZM16.2 1.6H20l.4 3.6h-5Z" />
      <path d="M18.6 1.6 39 5.2h-5.4L18 2.8 9 5.2H5.6Z" opacity="0.6" />
      <path d="M4.4 7.6H10v4.6H4.4Z" />
      <path d="M26.6 7.6h1v6h-1Z" opacity="0.75" />
      <path d="M23.2 13.6H31v3h-7.8Z" />
      <path d="M22.6 25.8H31V29h-8.4ZM4 22.4h9V29H4Z" opacity="0.6" />
    </>
  ),
  power_plant: (
    <>
      <path d="M4 29c3.4-7 4.2-14 3.4-21h11.2c-.8 7 0 14 3.4 21Z" />
      <path d="M16.4 29c3-6 3.6-11 3-16.4h9.4c-.6 5.4 0 10.4 3 16.4Z" opacity="0.6" />
      <path fillRule="evenodd" d="M33.6 17.4 41 14v3.4l7.4-3.4v3.4H60V29H33.6Zm14 2.2-5 5h3.2l-1.2 3.4 5.2-5.2h-3.2Z" />
      <path d="M52 4.4h4.4v11.4H52Z" opacity="0.75" />
    </>
  ),
  barracks: (
    <>
      <path fillRule="evenodd" d="M6 12h41v2h-1v15H7V14H6ZM10 16v3.4h3.4V16ZM16 16v3.4h3.4V16ZM22 16v3.4h3.4V16ZM28 16v3.4h3.4V16ZM34 16v3.4h3.4V16ZM40 16v3.4h3.4V16ZM10 22v3.4h3.4V22ZM16 22v3.4h3.4V22ZM34 22v3.4h3.4V22ZM40 22v3.4h3.4V22ZM23.4 22v7h6.6v-7Z" />
      <path d="M12 7.6h9V12h-9ZM27 9.4h5V12h-5ZM34 9.4h5V12h-5Z" opacity="0.6" />
      <path d="M53 3h1.2v26H53Z" />
      <path d="M54.2 3.6 62 4.8v4.4l-7.8 1.2Z" opacity="0.75" />
      <path d="M48.4 26.2h4v2.8h-4ZM55 26.2h6.4V29H55ZM56.2 23h4v2.6h-4Z" opacity="0.6" />
    </>
  ),
  refinery: (
    <>
      <path d="M24.2 2h4.6l.8 11.4h-6.2Z" />
      <path fillRule="evenodd" d="M19 13.4h18V29H19ZM22 16.4v2.4h12v-2.4ZM22 23v6h5v-6Z" />
      <path fillRule="evenodd" d="M2.6 23.6 19 13.6v3.8L11 22.3V29H9v-5.5l-3.4 2V29h-3Z" opacity="0.6" />
      <path fillRule="evenodd" d="m39.4 9.6 5.2-4 5.2 4V29H39.4ZM39.4 13.4v1h10.4v-1ZM39.4 21v1h10.4v-1Z" />
      <path fillRule="evenodd" d="m51 9.6 5.2-4 5.2 4V29H51ZM51 13.4v1h10.4v-1ZM51 21v1h10.4v-1Z" opacity="0.75" />
      <path d="M31.6 9.4H42V11h-8.8v2.6h-1.6Z" opacity="0.6" />
    </>
  ),
  war_factory: (
    <>
      <path fillRule="evenodd" d="M2 11.4 11 5v6.4L20 5v6.4L29 5v6.4L38 5v6.4L47 5v9.6H22V29H2Z" />
      <path d="M22 15.4h23v1.2H22ZM22 17.4h23v1.2H22Z" opacity="0.6" />
      <path d="M45 14.6h2v5.2h-2Z" />
      <path d="M5.4 15h12v3.4h-12Z" opacity="0.35" />
      <path fillRule="evenodd" d="M25.4 25.4h27.4l1.2 1.2-2.6 2.4H27.6L25 26.6ZM30 26.2a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2ZM35.4 26.2a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2ZM40.8 26.2a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2ZM46.2 26.2a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2Z" opacity="0.75" />
      <path d="M25 22.8h25.6l4 1-1.4 1.2H25.6ZM30 22.2l.8-2.6h9.4l3.6 1h17v1.2h-17l-.6.4Z" />
    </>
  ),
  radar: (
    <>
      <path fillRule="evenodd" d="M18.6 23.4a12 12 0 1 1 16.8 0ZM17 9.6v1h20v-1ZM15.4 16.4v1h23.2v-1ZM22.4 4.6c-3 5.6-3 12.4 0 18h1.2c-3-5.6-3-12.4 0-18ZM30.4 4.6c3 5.6 3 12.4 0 18h1.2c3-5.6 3-12.4 0-18Z" />
      <path d="M15 24.4h24V29H15Z" opacity="0.75" />
      <path fillRule="evenodd" d="M2.6 19.4h10.8V29H2.6ZM5 21.8v2.6h3.6v-2.6Z" />
      <path d="M5.4 17h4v2.4h-4Z" opacity="0.6" />
      <path fillRule="evenodd" d="M49.4 12h1v-1.6h2V12h1L57 29h-2.4l-3.2-4.2-3.2 4.2h-2.4ZM51.4 14.2l-1 4h2ZM50 19.8l-.8 3.6 2.2-1.8 2.2 1.8-.8-3.6Z" />
      <path fillRule="evenodd" d="M41.4 2.4h20v8.4h-20ZM43 4v2h3.6V4ZM47.8 4v2h3.4V4ZM52.4 4v2h3.4V4ZM57 4v2h2.8V4ZM43 7.2v2h3.6v-2ZM47.8 7.2v2h3.4v-2ZM52.4 7.2v2h3.4v-2ZM57 7.2v2h2.8v-2Z" />
    </>
  ),
  airfield: (
    <>
      <path fillRule="evenodd" d="M2.6 4.6h14.8l-2.2 7H4.8ZM5.4 6.6l.8 2.6h7.6l.8-2.6Z" />
      <path d="M9.2 1.4h1.6v3.2H9.2Z" opacity="0.75" />
      <path d="M7 12h6v17H7Z" />
      <path fillRule="evenodd" d="M17 29v-3.6C17 14.4 24.6 7 35 7s18 7.4 18 18.4V29h-3.6v-3.4C49.4 16.8 43.4 11 35 11s-14.4 5.8-14.4 14.6V29Z" />
      <path d="M21.8 24.4 32 21.6c.4-2 1.4-3.2 3-3.2s2.6 1.2 3 3.2l10.2 2.8v1.4l-9.8-.4c-.6 1.2-1.8 2-3.4 2s-2.8-.8-3.4-2l-9.8.4Z" />
      <path d="M29.2 14.8h1.4l1.6 5.4-1.4.6ZM40.8 14.8h-1.4l-1.6 5.4 1.4.6Z" />
      <path d="M34.4 27h1.2v2h-1.2ZM29.4 25.6h1.2V29h-1.2ZM39.4 25.6h1.2V29h-1.2Z" opacity="0.6" />
      <path d="M55.2 9h1.2v20h-1.2Z" />
      <path d="m56.4 9.4 6 1.4v2.4l-6 1.4Z" opacity="0.75" />
    </>
  ),
  naval_yard: (
    <>
      <path d="M2 23h27.4v6H2Z" opacity="0.6" />
      <path fillRule="evenodd" d="M5.4 13.6h16.8L24 23h-3.4l-1-4.6H8L7 23H3.6ZM8.8 15.6l-.3 1.2h10.6l-.3-1.2Z" />
      <path fillRule="evenodd" d="M5.4 7h11.8l2.6 2.4v3.2H5.4ZM14.6 8.6v2h3.2l-1.6-2Z" />
      <path d="m19.6 8.6 24-6.2.4 1.4-23.4 8.8h-1Z" />
      <path d="M8.4 7 11 1.2h1.6l1.6 5.8h-1.8l-.8-3.2L10.2 7ZM11.6 1.2l32 1.2v.8L11.6 2.2Z" opacity="0.75" />
      <path d="M42.4 3.6h1v7.8h-1Z" opacity="0.75" />
      <path d="M40.6 11.4h4.6v2h-4.6Z" />
      <path d="M31 20.2h22.6l9-1-5 7.8H33.4Z" />
      <path d="M35 16.6h4.6l1-2.6h6.6l1.4 2.6h2.6v2.8H35Z" opacity="0.75" />
      <path d="M53.4 17h3v-.8h5v1.2h-3l-.4 1.4h-4.6Z" />
      <path d="M31 27.8h32V29H31Z" opacity="0.35" />
    </>
  ),
  tech_center: (
    <>
      <path fillRule="evenodd" d="M14 5.4h20v13.2H14ZM16.4 7.4v3.8h2.8V7.4ZM20.6 7.4v3.8h2.8V7.4ZM24.8 7.4v3.8h2.8V7.4ZM29 7.4v3.8h2.8V7.4ZM16.4 12.8v3.8h2.8v-3.8ZM20.6 12.8v3.8h2.8v-3.8ZM24.8 12.8v3.8h2.8v-3.8ZM29 12.8v3.8h2.8v-3.8Z" />
      <path d="M34.8 8.6h4.4v10h-4.4Z" opacity="0.6" />
      <path fillRule="evenodd" d="M5 18.6h54v2h-1.2V29H6.2v-8.4H5ZM9 22.6V25h15.4v-2.4ZM39.6 22.6V25H55v-2.4ZM28 23v6h8v-6Z" />
      <path d="M19 3h7v2.4h-7Z" opacity="0.6" />
      <path d="M21.9.6h1.2V3h-1.2Z" />
      <path d="M45.4 5a7.6 7.6 0 0 0 10.8 9.6l-4.6-4.2 3.4-3.8-1-.9-3.4 3.9Z" />
      <path d="M48.4 14.8h3l1.2 3.8h-5.4Z" opacity="0.6" />
    </>
  ),
  superweapon_site: (
    <>
      <path fillRule="evenodd" d="M2 29 11.4 18.6h13.8v-2h13.6v2h13.8L62 29ZM27.4 29h9.2v-6.6h-9.2ZM13 21l-3.4 3.8h12V21ZM42.4 21v3.8h12L51 21Z" />
      <path d="M13 21h8.6v3.8h-12ZM42.4 21H51l3.4 3.8h-12Z" opacity="0.6" />
      <path d="M28.4 6.6C28.8 4 30.2 1.8 32 .2c1.8 1.6 3.2 3.8 3.6 6.4Z" />
      <path d="M28.2 7.6h7.6v8h-7.6Z" />
      <path d="M28.2 11 25 14v1.6h3.2ZM35.8 11l3.2 3v1.6h-3.2Z" opacity="0.75" />
      <path fillRule="evenodd" d="M42 3h5v14.6h-5ZM43.4 4.6v2.8l2.2-2.8ZM45.6 6.4l-2.2 2.8h2.2ZM43.4 10.6v2.8l2.2-2.8ZM45.6 12.4l-2.2 2.8h2.2ZM36.6 8.4H42V10h-5.4Z" opacity="0.6" />
    </>
  ),
  gun_turret: (
    <>
      <path d="M20.4 18.6h19.2l1.6 4H18.8Z" opacity="0.6" />
      <path fillRule="evenodd" d="m17 17.6 1.4-7L24 8h11l5.6 2.6 1.6 7ZM35 11.4v3h4.4l-.8-3Z" />
      <path d="M41 11.4h9.4v-.6h10v2.4h-10v-.2H41ZM41 14.4h9.4v-.2h10v2.4h-10V16H41Z" />
      <path d="M23 5.4h6V8h-6Z" opacity="0.75" />
      <path d="M8.6 26.2h8.8l.8 1.4-.8 1.4H8.6l-.8-1.4ZM19.6 26.2h9l.8 1.4-.8 1.4h-9l-.8-1.4ZM30.8 26.2h9l.8 1.4-.8 1.4h-9l-.8-1.4ZM42 26.2h9l.8 1.4L51 29h-9l-.8-1.4Z" />
      <path d="M14 22.8h9l.8 1.4-.8 1.4h-9l-.8-1.4ZM25.2 22.8h9l.8 1.4-.8 1.4h-9l-.8-1.4ZM36.4 22.8h9l.8 1.4-.8 1.4h-9l-.8-1.4Z" opacity="0.75" />
    </>
  ),
  missile_emplacement: (
    <>
      <path fillRule="evenodd" d="M2 29 7 20.6h6.4l2 4h33l2-4H57l5 8.4Z" />
      <path d="M24.4 16.6 34 12.8l4.6 10.8H22Z" opacity="0.6" />
      <path fillRule="evenodd" d="m11.6 13.6 31-11.8 4.4 11.6-31 11.8ZM15.4 15l.5 1.3L42 6.4l-.5-1.3ZM17 19.2l.5 1.3 26.1-9.9-.5-1.3Z" />
      <path d="m43.6 2.6 4.2-.4 2.2 1.2-1.4 2-3.4 1.4ZM46.4 9.8l4.2-.4 2.2 1.2-1.4 2-3.4 1.4Z" opacity="0.75" />
    </>
  ),
};
