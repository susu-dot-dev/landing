import { beforeEach, expect, rs, test } from "@rstest/core";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Org, OrgMember } from "@/lib/orgs";
import { OrgInspector } from "./OrgInspector";

const mocks = rs.hoisted(() => ({
  renameOrg: rs.fn(),
  setMemberAdmin: rs.fn(),
  revokeMember: rs.fn(),
}));

rs.mock("@/lib/orgs", () => ({
  ORG_ERROR_MESSAGES: {
    unauthenticated: "Your session ended.",
    org_last_admin: "Must keep one admin.",
    self_revoke_refused: "Cannot revoke self.",
    org_admin_required: "Admin required.",
    unknown: "Something went wrong.",
  },
  isValidOrgName: (name: string) => name.trim().length > 0 && name.trim().length <= 256,
  renameOrg: mocks.renameOrg,
  setMemberAdmin: mocks.setMemberAdmin,
  revokeMember: mocks.revokeMember,
}));

const ORG: Org = {
  id: "org-1",
  kind: "standard",
  name: "Acme Studio",
  createdBy: "u-1",
  createdAt: 1700000000,
  status: "active",
};

const MEMBER: OrgMember = {
  id: "u-2",
  orgId: "org-1",
  name: "Hana Takahashi",
  admin: false,
  status: "active",
  createdAt: 1700000010,
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

beforeEach(() => {
  mocks.renameOrg.mockReset();
  mocks.setMemberAdmin.mockReset();
  mocks.revokeMember.mockReset();
});

test("inspects member, promotes/demotes, revokes, handles errors, and closes on Escape", async () => {
  const onClose = rs.fn();
  const onMemberUpdated = rs.fn();
  const onUnauthenticated = rs.fn();

  mocks.setMemberAdmin
    .mockResolvedValueOnce({ ok: false, code: "unauthenticated" })
    .mockResolvedValueOnce({ ok: false, code: "org_last_admin" })
    .mockResolvedValueOnce({ ok: true, data: { ...MEMBER, admin: true } });
  mocks.revokeMember
    .mockResolvedValueOnce({ ok: false, code: "unauthenticated" })
    .mockResolvedValueOnce({ ok: false, code: "self_revoke_refused" })
    .mockResolvedValueOnce({
      ok: true,
      data: { ...MEMBER, status: "revoked", revokedAt: 1700005000 },
    });

  const { rerender } = render(
    <OrgInspector
      mode={{ kind: "member", member: MEMBER }}
      orgName="Acme Studio"
      currentUserId="u-1"
      viewerCanAdminister={true}
      palette="sumi"
      onClose={onClose}
      onOrgUpdated={rs.fn()}
      onMemberUpdated={onMemberUpdated}
      onUnauthenticated={onUnauthenticated}
    />,
  );

  await userEvent.click(screen.getByRole("button", { name: "Make admin" }));
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await userEvent.click(screen.getByRole("button", { name: "Make admin" }));
  await userEvent.click(screen.getByRole("button", { name: "Make admin" }));
  expect(onUnauthenticated).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByRole("button", { name: "Make admin" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Must keep one admin.");
  await userEvent.click(screen.getByRole("button", { name: "Make admin" }));
  expect(onMemberUpdated).toHaveBeenCalledTimes(1);

  await userEvent.click(screen.getByRole("button", { name: "Delete member" }));
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await userEvent.click(screen.getByRole("button", { name: "Delete member" }));
  await userEvent.click(screen.getByRole("button", { name: "Delete member" }));
  expect(onUnauthenticated).toHaveBeenCalledTimes(2);
  await userEvent.click(screen.getByRole("button", { name: "Delete member" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Cannot revoke self.");
  await userEvent.click(screen.getByRole("button", { name: "Delete member" }));
  expect(onMemberUpdated).toHaveBeenCalledTimes(2);

  // Switch to admin current user (Remove admin, no revoke button)
  rerender(
    <OrgInspector
      mode={{ kind: "member", member: { ...MEMBER, id: "u-1", admin: true } }}
      orgName="Acme Studio"
      currentUserId="u-1"
      viewerCanAdminister={true}
      palette="twilight"
      onClose={onClose}
      onOrgUpdated={rs.fn()}
      onMemberUpdated={onMemberUpdated}
      onUnauthenticated={onUnauthenticated}
    />,
  );
  expect(screen.getByText("Your account")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Delete member" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Remove admin" }));
  expect(screen.getByText(/Remove administrator access/)).toBeInTheDocument();

  // Switch to revoked member
  rerender(
    <OrgInspector
      mode={{
        kind: "member",
        member: { ...MEMBER, id: "u-3", status: "revoked", revokedAt: 1700005000 },
      }}
      orgName="Acme Studio"
      currentUserId="u-1"
      viewerCanAdminister={true}
      palette="nocturne"
      onClose={onClose}
      onOrgUpdated={rs.fn()}
      onMemberUpdated={onMemberUpdated}
      onUnauthenticated={onUnauthenticated}
    />,
  );
  expect(screen.getAllByText("Deleted")).toHaveLength(3);

  fireEvent.keyDown(window, { key: "Enter" });
  fireEvent.keyDown(window, { key: "Escape" });
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("inspects and renames organization and ignores async results after unmount", async () => {
  const onOrgUpdated = rs.fn();
  const onUnauthenticated = rs.fn();

  mocks.renameOrg
    .mockResolvedValueOnce({ ok: false, code: "unauthenticated" })
    .mockResolvedValueOnce({ ok: false, code: "org_admin_required" })
    .mockResolvedValueOnce({ ok: true, data: { ...ORG, name: "Acme Labs" } });

  const view = render(
    <OrgInspector
      mode={{ kind: "org", org: ORG, activeMembers: 3, adminCount: 1, sandboxCount: 2 }}
      orgName="Acme Studio"
      currentUserId="u-1"
      viewerCanAdminister={true}
      palette="sumi"
      onClose={rs.fn()}
      onOrgUpdated={onOrgUpdated}
      onMemberUpdated={rs.fn()}
      onUnauthenticated={onUnauthenticated}
    />,
  );

  expect(screen.getByText("3 active · 1 admin")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Rename organization" }));
  const input = screen.getByLabelText("Organization name");
  await userEvent.clear(input);
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(screen.getByText(/shorter, plain organization name/)).toBeInTheDocument();

  await userEvent.type(input, "Acme Labs");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(onUnauthenticated).toHaveBeenCalledTimes(1);
  await userEvent.type(input, "!");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Admin required.");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(onOrgUpdated).toHaveBeenCalledWith({ ...ORG, name: "Acme Labs" });

  await userEvent.click(screen.getByRole("button", { name: "Rename organization" }));
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  view.unmount();

  // Unmount during pending admin toggle, revoke, and org rename
  const adminDef = deferred<{ ok: true; data: OrgMember }>();
  const revokeDef = deferred<{ ok: true; data: OrgMember }>();
  const renameDef = deferred<{ ok: true; data: Org }>();
  mocks.setMemberAdmin.mockReturnValueOnce(adminDef.promise);
  mocks.revokeMember.mockReturnValueOnce(revokeDef.promise);
  mocks.renameOrg.mockReturnValueOnce(renameDef.promise);

  const onClose = rs.fn();
  const v1 = render(
    <OrgInspector
      mode={{ kind: "member", member: MEMBER }}
      orgName="Acme Studio"
      currentUserId="u-1"
      viewerCanAdminister={true}
      palette="sumi"
      onClose={onClose}
      onOrgUpdated={rs.fn()}
      onMemberUpdated={rs.fn()}
      onUnauthenticated={rs.fn()}
    />,
  );
  // Escape is ignored while a modal dialog is open on top of the inspector
  const openDialog = document.createElement("dialog");
  openDialog.setAttribute("open", "");
  document.body.appendChild(openDialog);
  fireEvent.keyDown(window, { key: "Escape" });
  expect(onClose).not.toHaveBeenCalled();
  openDialog.remove();

  await userEvent.click(screen.getByRole("button", { name: "Make admin" }));
  fireEvent.click(screen.getByRole("button", { name: "Make admin" }));
  fireEvent.click(screen.getByRole("button", { name: "Make admin" }));
  expect(mocks.setMemberAdmin).toHaveBeenCalledTimes(1);
  v1.unmount();
  await act(async () => adminDef.resolve({ ok: true, data: MEMBER }));

  const v2 = render(
    <OrgInspector
      mode={{ kind: "member", member: MEMBER }}
      orgName="Acme Studio"
      currentUserId="u-1"
      viewerCanAdminister={true}
      palette="sumi"
      onClose={rs.fn()}
      onOrgUpdated={rs.fn()}
      onMemberUpdated={rs.fn()}
      onUnauthenticated={rs.fn()}
    />,
  );
  await userEvent.click(screen.getByRole("button", { name: "Delete member" }));
  fireEvent.click(screen.getByRole("button", { name: "Delete member" }));
  fireEvent.click(screen.getByRole("button", { name: "Delete member" }));
  expect(mocks.revokeMember).toHaveBeenCalledTimes(1);
  v2.unmount();
  await act(async () => revokeDef.resolve({ ok: true, data: MEMBER }));

  const v3 = render(
    <OrgInspector
      mode={{ kind: "org", org: ORG, activeMembers: 3, adminCount: 2, sandboxCount: 0 }}
      orgName="Acme Studio"
      currentUserId="u-1"
      viewerCanAdminister={true}
      palette="sumi"
      onClose={rs.fn()}
      onOrgUpdated={rs.fn()}
      onMemberUpdated={rs.fn()}
      onUnauthenticated={rs.fn()}
    />,
  );
  expect(screen.getByText("3 active · 2 admins")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Rename organization" }));
  const renameForm = screen.getByLabelText("Organization name").closest("form") as HTMLFormElement;
  fireEvent.submit(renameForm);
  fireEvent.submit(renameForm);
  expect(mocks.renameOrg).toHaveBeenCalledTimes(4);
  v3.unmount();
  await act(async () => renameDef.resolve({ ok: true, data: ORG }));

  const onEditProfile = rs.fn();
  render(
    <OrgInspector
      mode={{ kind: "member", member: { ...MEMBER, id: "u-1", picture: "monogram:indigo:U1" } }}
      orgName="Acme Studio"
      currentUserId="u-1"
      viewerCanAdminister={false}
      palette="sumi"
      onClose={rs.fn()}
      onOrgUpdated={rs.fn()}
      onMemberUpdated={rs.fn()}
      onEditProfile={onEditProfile}
      onUnauthenticated={rs.fn()}
    />,
  );
  await userEvent.click(screen.getByRole("button", { name: "Edit profile" }));
  expect(onEditProfile).toHaveBeenCalledTimes(1);
});
