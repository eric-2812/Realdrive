# Baking the textures in `public/tex` and the models in `public/models`

Only needed to change the look; the baked files are committed.

1. Download the 1k `diff` and `nor_gl` maps named in `assemble.py` and `facades.html`, and the glTF models named in `trees.json`, `models.json` and `paint.html`, from [Poly Haven](https://polyhaven.com) (CC0). Put the maps in one folder as `<name>_diff_1k.jpg` / `<name>_nor_gl_1k.jpg`, and each model in `<models>/<name>/<name>.gltf`. Install `meshoptimizer` in a folder of its own.
2. Start `npm run dev` with those folders reachable by the server.
3. `node facades.cjs <origin> <maps url> <baked dir>` models each facade in 3D and bakes it with ambient occlusion. `node relief.cjs <origin> <maps url>` writes the depth of its windows and doors to `src/core/facades.js`; run both after changing a facade.
4. `node trees.cjs <origin> <models url> <meshoptimizer url>/meshopt_simplifier.js <baked dir>` turns each tree into a light one (simplified trunk, clusters of leaves on crossed cards) and photographs it for the far view. Its aspect and height go in `SPECIES` (`src/core/vegetation.js`).
5. `node paint.cjs <origin> <models url> <models dir> <baked dir>` paints cars, signs and street furniture (modelled in `cars.js` and `street.js`), and the grass. `cars.html` shows the cars.
6. `node models.mjs <models dir> <baked dir> <meshoptimizer dir> ../../public/models/models.bin` packs every model.
7. `python3 assemble.py <maps dir> <baked dir> ../../public/tex` (needs numpy, scipy, Pillow) makes everything else and writes the WebP files. Add `pictures [name ...]` to redo only the ones from steps 4 and 5.
