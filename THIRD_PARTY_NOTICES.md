# Third-party software

The Button, Checkbox and DropdownMenu components under `src/client/components/ui`
are adapted from the [shadcn/ui new-york registry](https://ui.shadcn.com).
They are actual Radix-based shadcn components; their source is vendored and styled
locally. The project does not fetch the registry at runtime.

shadcn/ui — MIT License, Copyright (c) 2023 shadcn

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

Other dependencies retain their respective licenses. `bun.lock` records exact
versions and upstream integrity hashes. The executable includes Bun, React,
Radix, Lucide, dnd-kit, unified/remark, Zod and their transitive dependencies.
Bun's runtime includes additional upstream components; see its
[license notices](https://github.com/oven-sh/bun/blob/main/LICENSE.md).
