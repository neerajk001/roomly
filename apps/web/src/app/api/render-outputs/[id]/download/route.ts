import { GET as renderFile } from "../file/route";
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const url = new URL(request.url);
  url.searchParams.set("variant", "download");
  return renderFile(new Request(url, request), context);
}
