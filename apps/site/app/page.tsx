import { Agents } from "@/components/agents";
import { Behaviour } from "@/components/behaviour";
import { Footer } from "@/components/footer";
import { Header } from "@/components/header";
import { Hero } from "@/components/hero";
import { Look } from "@/components/look";
import { Projects } from "@/components/projects";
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
    <main id="top" tabIndex={-1}>
      <Hero />
      <Projects />
      <Look />
      <Agents />
      <Security />
      <Start />
    </main>
    <Footer />
    <Behaviour />
  </>
);

export default Page;
