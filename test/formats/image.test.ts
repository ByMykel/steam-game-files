import assert from "node:assert/strict";
import { test } from "node:test";
import { getImageName, getSavedName, isImageName, toImage } from "../../src/formats/image.ts";
import { encodePng } from "../../src/formats/png.ts";
import { createResource } from "../helpers.ts";

test("the name of an image is the one it had before it was compiled", () => {
    assert.equal(getImageName("econ/tag_png.vtex_c"), "econ/tag.png");
    assert.equal(getImageName("econ/tag_small_png.vtex_c"), "econ/tag_small.png");
    assert.equal(getImageName("econ/set.vsvg_c"), "econ/set.svg");
    assert.equal(getImageName("econ/photo_jpg.vtex_c"), "econ/photo.jpg");
    assert.equal(getImageName("econ/smelting_psd.vtex_c"), "econ/smelting.psd");
    assert.equal(getImageName("econ/icon_tga.vtex_c"), "econ/icon.tga");
    assert.equal(getImageName("econ/loadingscreen.vtex_c"), "econ/loadingscreen.png");
    assert.equal(
        getImageName("materials/backpack/key_large.vtf"),
        "materials/backpack/key_large.png",
    );
    assert.equal(getImageName("scripts/items/items_game.txt"), null);
});

test("an SVG is the text after its header", () => {
    const file = createResource(Buffer.from("123456<svg></svg>"), Buffer.from("other"));
    assert.equal(toImage("set.vsvg_c", file).toString(), "<svg></svg>");
});

test("errors say which image it was", () => {
    assert.throws(
        () => toImage("econ/a_png.vtex_c", Buffer.alloc(4)),
        /^Error: econ\/a_png\.vtex_c: /,
    );
});

test("the saved name has the format of the image", () => {
    const png = encodePng({ data: Buffer.alloc(4), width: 1, height: 1 });
    const jpeg = Buffer.from([0xff, 0xd8, 0xff]);
    assert.equal(getSavedName("tag.png", png), "tag.png");
    assert.equal(getSavedName("photo.jpg", jpeg), "photo.jpg");
    assert.equal(getSavedName("set.svg", Buffer.from("<svg></svg>")), "set.svg");
    // Valve compiled these as something else
    assert.equal(getSavedName("photo.jpg", png), "photo.jpg.png");
    assert.equal(getSavedName("smelting.psd", png), "smelting.psd.png");
});

test("knows if a name is an image or a folder", () => {
    for (const name of ["a.png", "a.svg", "a.jpg", "a.psd", "a.tga"]) assert.ok(isImageName(name));
    for (const name of ["econ", "econ/png", "econ.png/tools"]) assert.ok(!isImageName(name));
});

test("a file that isn't an image is an error", () => {
    assert.throws(() => toImage("notes.txt", Buffer.alloc(4)), /notes\.txt isn't an image/);
});
