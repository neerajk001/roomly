import { PricingSection } from "@/components/marketing/pricing-section";
import { FAQSection } from "@/components/marketing/faq-section";
export const metadata = { title: "Pricing" };
export default function PricingPage() {
  return (
    <>
      <h1 className="sr-only">RoomDesigner pricing</h1>
      <PricingSection />
      <FAQSection />
    </>
  );
}
