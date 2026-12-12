import { getCollection } from "astro:content";
import { exportsFor } from "../../utils/citation";
import { portfolio, workFor } from "../../utils/works";

export async function getStaticPaths() {
  const gigs = await getCollection("livecoding");
  const works = [portfolio(gigs), ...[...gigs, ...(await getCollection("ntro"))].map(workFor)];
  return works.flatMap((w) =>
    w
      ? Object.entries(exportsFor(w)).map(([ext, body]) => ({
          params: { file: w.key + "." + ext },
          props: { body },
        }))
      : [],
  );
}

export function GET({ props }: { props: { body: string } }) {
  return new Response(props.body);
}
