import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";

function loadTsModule(file, mocks = {}, globals = {}) {
  const source = fs.readFileSync(path.join(import.meta.dirname, "..", file), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const loaded = { exports: {} };
  vm.runInNewContext(outputText, {
    module: loaded,
    exports: loaded.exports,
    require: (name) => {
      if (name in mocks) return mocks[name];
      throw new Error(`Unexpected dependency: ${name}`);
    },
    ...globals,
  });
  return loaded.exports;
}

function findNodes(node, predicate, out = []) {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const item of node) findNodes(item, predicate, out);
    return out;
  }
  if (predicate(node)) out.push(node);
  if (node.props?.children) findNodes(node.props.children, predicate, out);
  return out;
}

test("OnboardingAvatarTitleField renders centered Upload label, + badge, MUI standard multiline PROFESSIONAL TITLE, active-only char count, and strips newlines", () => {
  const jsx = (type, props) => ({ type, props });
  const TextFieldMock = (props) => ({ type: "TextFieldMock", props });
  const PlusMock = (props) => ({ type: "PlusMock", props });

  let focused = false;
  const renderWithFocus = (isFocused, titleValue = "Staff Engineer", maxLength = 20) => {
    focused = isFocused;
    const mod = loadTsModule("components/ui/OnboardingAvatarTitleField.tsx", {
      react: {
        useState: () => [focused, (next) => { focused = next; }],
      },
      "react/jsx-runtime": { jsx, jsxs: jsx },
      "next/image": { default: "NextImage" },
      "lucide-react": { Plus: PlusMock },
      "@mui/material/TextField": { default: TextFieldMock },
      "./OnboardingAvatarTitleField.module.css": {
        default: {
          wrapper: "wrapper",
          row: "row",
          photoAvatarWrap: "photoAvatarWrap",
          photoAvatarInner: "photoAvatarInner",
          photoAvatar: "photoAvatar",
          photoScrim: "photoScrim",
          uploadOverlayTrigger: "uploadOverlayTrigger",
          labelText: "labelText",
          labelTrack: "labelTrack",
          labelUp: "labelUp",
          photoPlusBtn: "photoPlusBtn",
          hiddenFileInput: "hiddenFileInput",
          titleWrap: "titleWrap",
          charCounter: "charCounter",
          charCounterVisible: "charCounterVisible",
          photoErrorText: "photoErrorText",
        },
      },
    });
    return { mod, TextFieldMock, PlusMock, titleValue, maxLength };
  };

  let updatedTitle = "";
  const { mod } = renderWithFocus(false);
  const tree = mod.default({
    inputId: "test-photo-upload",
    fileInputRef: { current: null },
    profilePhotoSrc: "/assets/img/manportrait.png",
    photoAlt: "Profile",
    isRemoteOrUploadedPhoto: false,
    onPhotoChange: () => {},
    photoError: "Image must be 5MB or smaller.",
    professionalTitle: "Staff Engineer",
    onProfessionalTitleChange: (val) => {
      updatedTitle = val;
    },
    maxLength: 20,
  });

  const labels = findNodes(tree, (n) => n.type === "label");
  assert.equal(labels.length, 1);
  assert.equal(labels[0].props.htmlFor, "test-photo-upload");
  assert.equal(labels[0].props["aria-label"], "Upload profile photo");

  const labelTracks = findNodes(tree, (n) => n.props?.className === "labelTrack");
  assert.equal(labelTracks.length, 1);
  assert.equal(labelTracks[0].props.children[0].props.children, "Upload");

  const plusBadges = findNodes(tree, (n) => n.props?.className === "photoPlusBtn");
  assert.equal(plusBadges.length, 1);

  const blurredCounters = findNodes(tree, (n) => String(n.props?.className || "").includes("charCounter"));
  assert.equal(blurredCounters.length, 1);
  assert.equal(blurredCounters[0].props.className.includes("charCounterVisible"), false);
  assert.equal(blurredCounters[0].props["aria-hidden"], true);

  const textFields = findNodes(tree, (n) => n.type === TextFieldMock);
  assert.equal(textFields.length, 1);
  assert.equal(textFields[0].props.variant, "standard");
  assert.equal(textFields[0].props.label, "Professional Title");
  assert.equal(textFields[0].props.placeholder, "E.g. Software Engineer");
  assert.equal(textFields[0].props.multiline, true);
  assert.equal(textFields[0].props.maxRows, 3);
  const shrinkLabelSx = textFields[0].props.sx["& .MuiInputLabel-root.MuiInputLabel-shrink"];
  assert.equal(shrinkLabelSx.fontSize, "12px");
  assert.equal(shrinkLabelSx.transform, "translate(0, -1.5px) scale(1)");
  const inputSx = textFields[0].props.sx["& .MuiInputBase-input, & .MuiInputBase-input:hover, & .MuiInputBase-input:focus, & .MuiInputBase-input:focus-visible"];
  assert.equal(inputSx.paddingRight, "52px");
  assert.equal(inputSx.border, "none !important");
  assert.equal(inputSx.outline, "none !important");
  assert.equal(inputSx.boxShadow, "none !important");

  textFields[0].props.onFocus();
  assert.equal(focused, true);
  textFields[0].props.onBlur();
  assert.equal(focused, false);

  const activeTree = renderWithFocus(true).mod.default({
    inputId: "test-photo-upload",
    fileInputRef: { current: null },
    profilePhotoSrc: "/assets/img/manportrait.png",
    photoAlt: "Profile",
    isRemoteOrUploadedPhoto: false,
    onPhotoChange: () => {},
    professionalTitle: "",
    onProfessionalTitleChange: () => {},
    maxLength: 160,
  });
  const activeCounters = findNodes(activeTree, (n) => String(n.props?.className || "").includes("charCounter"));
  assert.equal(activeCounters.length, 1);
  assert.equal(activeCounters[0].props.className.includes("charCounterVisible"), true);
  assert.equal(activeCounters[0].props["aria-hidden"], false);
  assert.equal(activeCounters[0].props.children, "0/160");

  let prevented = false;
  textFields[0].props.onKeyDown({
    key: "Enter",
    preventDefault: () => {
      prevented = true;
    },
  });
  assert.equal(prevented, true);

  textFields[0].props.onChange({ target: { value: "Lead\nArchitect & Advisor" } });
  assert.equal(updatedTitle, "Lead Architect & Adv");

  const alerts = findNodes(tree, (n) => n.props?.role === "alert");
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].props.children, "Image must be 5MB or smaller.");
});

test("IdentityStep, PersonalisationStep, and seeker-onboarding wire OnboardingAvatarTitleField without old Profile Photo text or + badge", () => {
  const identitySource = fs.readFileSync(
    path.join(import.meta.dirname, "..", "components/expert/onboarding/IdentityStep.tsx"),
    "utf8",
  );
  const personalisationSource = fs.readFileSync(
    path.join(import.meta.dirname, "..", "components/seeker/onboarding/PersonalisationStep.tsx"),
    "utf8",
  );
  const seekerPageSource = fs.readFileSync(
    path.join(import.meta.dirname, "..", "app/seeker/seeker-onboarding/page.tsx"),
    "utf8",
  );

  for (const src of [identitySource, personalisationSource]) {
    assert.match(src, /<OnboardingAvatarTitleField/);
    assert.doesNotMatch(src, /Profile Photo/);
    assert.doesNotMatch(src, /Clear, professional headshot\. Max 5MB\./);
    assert.doesNotMatch(src, /photoPlusBtn/);
  }

  assert.match(personalisationSource, /role:\s*professionalTitle\.trim\(\)\s*\|\|\s*location\.trim\(\)\s*\|\|\s*"Seeker"/);
  assert.match(seekerPageSource, /onboardingMetadata:\s*\{\s*professionalTitle:\s*professionalTitle\.trim\(\)/);
  assert.match(personalisationSource, /profilePhotoSrc\.startsWith\("https:\/\/"\)/);

  const avatarCss = fs.readFileSync(
    path.join(import.meta.dirname, "..", "components/ui/OnboardingAvatarTitleField.module.css"),
    "utf8",
  );
  assert.match(
    avatarCss,
    /\.uploadOverlayTrigger\s*\{[^}]*top:\s*32px;[^}]*height:\s*16px;[^}]*background:\s*rgba\(17,\s*17,\s*17,\s*0\.8\);/s,
  );
  assert.match(avatarCss, /\.photoPlusBtn\s*\{/);

  const identityCss = fs.readFileSync(
    path.join(import.meta.dirname, "..", "components/expert/onboarding/IdentityStep.module.css"),
    "utf8",
  );
  assert.doesNotMatch(identityCss, /\.fieldLabel\s*\{[^}]*text-transform:\s*uppercase;/s);
});

test("OnboardingAvatarTitleField switches Upload to Replace when a custom or remote photo is present", () => {
  const jsx = (type, props) => ({ type, props });
  const TextFieldMock = (props) => ({ type: "TextFieldMock", props });
  const PlusMock = (props) => ({ type: "PlusMock", props });

  const mod = loadTsModule("components/ui/OnboardingAvatarTitleField.tsx", {
    react: { useState: (init) => [init, () => {}] },
    "react/jsx-runtime": { jsx, jsxs: jsx },
    "next/image": { default: "NextImage" },
    "lucide-react": { Plus: PlusMock },
    "@mui/material/TextField": { default: TextFieldMock },
    "./OnboardingAvatarTitleField.module.css": {
      default: {
        wrapper: "wrapper",
        row: "row",
        photoAvatarWrap: "photoAvatarWrap",
        photoAvatarInner: "photoAvatarInner",
        photoAvatar: "photoAvatar",
        uploadOverlayTrigger: "uploadOverlayTrigger",
        labelText: "labelText",
        labelTrack: "labelTrack",
        labelUp: "labelUp",
        photoPlusBtn: "photoPlusBtn",
        hiddenFileInput: "hiddenFileInput",
        titleWrap: "titleWrap",
        charCounter: "charCounter",
        charCounterVisible: "charCounterVisible",
        photoErrorText: "photoErrorText",
      },
    },
  });

  const tree = mod.default({
    inputId: "test-photo-replace",
    fileInputRef: { current: null },
    profilePhotoSrc: "https://lh3.googleusercontent.com/avatar.jpg",
    photoAlt: "Profile",
    isRemoteOrUploadedPhoto: true,
    onPhotoChange: () => {},
    professionalTitle: "Advisor",
    onProfessionalTitleChange: () => {},
  });

  const labels = findNodes(tree, (n) => n.type === "label");
  assert.equal(labels[0].props["aria-label"], "Replace profile photo");
  const labelTracks = findNodes(tree, (n) => n.props?.className === "labelTrack");
  assert.equal(labelTracks[0].props.children[0].props.children, "Replace");
});
