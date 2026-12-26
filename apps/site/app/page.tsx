import { Footer } from "@/components/footer";
import { Header } from "@/components/header";
import { Hero } from "@/components/hero";
import { How } from "@/components/how";
import { Machine } from "@/components/machine";
import { Projects } from "@/components/projects";
import { Providers } from "@/components/providers";
import { Reveal } from "@/components/reveal";
import { Security } from "@/components/security";
import { Start } from "@/components/start";

const Page = () => (
  <>
    <a
      className="bg-fg text-page fixed top-2 left-2 z-[60] -translate-y-24 rounded-full px-4 py-3 text-sm font-medium focus-visible:translate-y-0"
      href="#top"
    >
      Skip to content
    </a>
    <Header />
    <main>
      <Hero />
      <How />
      <Machine />
      <Projects />
      <Providers />
      <Security />
      <Start />
    </main>
    <Footer />
    <Reveal />
  </>
);

export default Page;
