import { Ajv2020 } from "ajv/dist/2020";
import addFormats from "ajv-formats";
import spec from "../../docs/openapi.json";

const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats(ajv);
type Content = { description?: string; content?: Record<string, { schema: object }> };
type Command = { requestBody?: Content; responses: Record<string, Content> };
const paths: Record<string, Record<string, Command>> = spec.paths;
const schemas: Record<string, object> = spec.components.schemas;
const contract = (entry: Content | undefined) => {
  const schema = entry?.content?.["application/json"]?.schema;
  if (!schema) return null;
  if ("$ref" in schema) {
    const value = schemas[String(schema.$ref).split("/").at(-1)!];
    if (!value) throw Error("Unknown schema reference");
    return ajv.compile(value);
  }
  return ajv.compile({ components: spec.components, ...schema });
};
const validators = new Map(
  Object.entries(paths).flatMap(([path, methods]) =>
    Object.entries(methods).map(
      ([method, entry]) =>
        [
          method.toUpperCase() + " " + path,
          {
            request: contract(entry.requestBody),
            responses: new Map(Object.entries(entry.responses).map(([code, value]) => [code, contract(value)])),
          },
        ] as const,
    ),
  ),
);
export function checkContract(path: string, method: string, body: unknown, status: number, result: unknown) {
  const name = method + " /" + path.replace(/[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}/gi, "{id}");
  const operation = validators.get(name);
  if (!operation) throw Error("Missing OpenAPI operation " + name);
  const response = operation.responses.get(status < 400 ? String(status) : "default");
  if (response === undefined) throw Error(name + " unexpected HTTP " + status);
  if (operation.request && !operation.request(body))
    throw Error(name + " request " + ajv.errorsText(operation.request.errors));
  if (response && !response(result)) throw Error(name + " response " + ajv.errorsText(response.errors));
}
