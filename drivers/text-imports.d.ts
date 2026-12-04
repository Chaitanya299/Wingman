// Bun inlines `import x from "./file.md" with { type: "text" }` as a string; bun-types declares *.txt but not *.md.
declare module "*.md" {
  const text: string;
  export default text;
}
