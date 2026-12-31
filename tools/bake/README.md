# Baking the textures in `public/tex`

Only needed to change the look; the baked files are committed.

1. Download the 1k `diff` and `nor_gl` maps named in `assemble.py` and `facades.html`, and the glTF models in `trees.json`, from [Poly Haven](https://polyhaven.com) (CC0). Put the maps in one folder as `<name>_diff_1k.jpg` / `<name>_nor_gl_1k.jpg`, and each model in `<models>/<name>/<name>.gltf`.
2. Start `npm run dev` with both folders reachable by the server.
3. `node facades.cjs <origin> <maps url> <baked dir>` models each facade in 3D and bakes it with ambient occlusion.
4. `node trees.cjs <origin> <models url> <baked dir>` renders each tree from the front and the side.
5. `python3 assemble.py <maps dir> <baked dir> ../../public/tex` (needs numpy, scipy, Pillow) makes everything else and writes the WebP files.
