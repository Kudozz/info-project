// info-sec\app\page.tsx

import type { Metadata } from "next";
import Link from 'next/link';
import AuthForm from "@/components/AuthForm";
import { Lavishly_Yours, Old_Standard_TT, Hubballi } from 'next/font/google'
import './globals.css'

const LavishlyYours= Lavishly_Yours({ subsets: ['latin'], weight: '400' });
const OldStandardTT = Old_Standard_TT({ subsets: ['latin'], weight: '400' });
const HubballiF = Hubballi({ subsets: ['latin'], weight: '400' });

export const metadata: Metadata = {
  title: "Welcome",
  description: "Create a an account to start jorunaling",
};

export default function Page() {
  return (
    <div className="welcome">
      <div className="welcome-text">
        <h1 className={LavishlyYours.className + " pretty"}>Atlas</h1>
        <h2 className={OldStandardTT.className}>    map your inner world</h2>
        <p className={HubballiF.className}>Are you tired of random people or nosey parents and siblings getting into your private journal? Look no further. We have the perfect solution for you.</p>
      </div>

      <div className="welcome-btns">
        <Link className={`${HubballiF.className} fancyBtn px-16 py-4 my-2.5 mr-20 w-[200px]`} href="/signup">
          sign up
        </Link>
        <Link className={`${HubballiF.className} fancyBtn px-18 py-4 my-2.5 mr-20 w-[200px]`} href="/login">
          log in
        </Link>
      </div>
    </div>
  );
}
