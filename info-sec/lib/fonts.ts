// info-sec\lib\fonts.ts
// next/font must be called at module scope; exporting from here lets every page share them.
import { Lavishly_Yours, Old_Standard_TT, Hubballi } from "next/font/google";

export const logoFont = Lavishly_Yours({ subsets: ["latin"], weight: "400" });
export const headingFont = Old_Standard_TT({ subsets: ["latin"], weight: "400" });
export const bodyFont = Hubballi({ subsets: ["latin"], weight: "400" });