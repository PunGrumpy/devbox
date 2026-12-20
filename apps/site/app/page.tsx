import { Footer } from "@/components/footer";
import { Header } from "@/components/header";
import { Hero } from "@/components/hero";
import { How } from "@/components/how";
import { Machine } from "@/components/machine";
import { Providers } from "@/components/providers";
import { Reveal } from "@/components/reveal";
import { Security } from "@/components/security";
import { Start } from "@/components/start";

const Page = () => (
  <>
    <a
      className="bg-fg text-page text-button fixed top-3 left-3 z-[60] -translate-y-20 rounded-full px-4 py-2.5 font-medium focus-visible:translate-y-0"
      href="#top"
    >
      Skip to content
    </a>
    <Header />
    <main>
      <Hero />
      <How />
      <Machine />
      <Providers />
      <Security />
      <Start />
    </main>
    <Footer />
    <Reveal />
  </>
);

export default Page;
