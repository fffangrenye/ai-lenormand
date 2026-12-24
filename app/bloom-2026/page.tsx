import type {Metadata} from "next";
import Bloom from "./Bloom";
const title="2026，属于你的年度花朵报告";
const images=["/bloom/cover.v1.webp"];
export const metadata:Metadata={title,description:"Flora Lenormand · My Year in Bloom",alternates:{canonical:"/bloom-2026"},
 openGraph:{title,url:"/bloom-2026",images,description:"开启你的 Flora 年度报告"},twitter:{card:"summary_large_image",title,images}};
export default function Page(){return <Bloom/>}
