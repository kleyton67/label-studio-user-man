import { types } from "mobx-state-tree";
import { User } from "./Users";
import { StringOrNumberID } from "./types";

// User chips always embed their own user snapshot — they must never fall back to
// `types.reference(User)`.
//
// MST resolves a reference through the identifier cache of the whole root, so the
// referenced id has to be unique in the tree. Since FIT-1658 the tasks API embeds the
// full profile of every annotator into each row, so the same user id exists many times
// (`/taskStore/list/*/annotators/*/user`), and the global user list (`store.users`) is
// not fetched anymore, so there is no canonical node to point at either. A chip that
// arrives with only an id (`updated_by: [{ user_id: 5 }]`, `reviewers: [5]`,
// `comment_authors`, or a user whose name/email are empty) used to be turned into a
// reference and crashed the whole Data Manager tab while the task list snapshot was
// applied:
//   Cannot resolve a reference to type 'User' with id: '5' unambigously, there are
//   multiple candidates: /taskStore/list/0/annotators/0/user, ...
const EmbeddedUser = types.late(() => User);

const asObject = (value) => (value && typeof value === "object" ? value : null);

export const Assignee = types
  .model("Assignee", {
    id: StringOrNumberID,
    user: EmbeddedUser,
    review: types.maybeNull(types.enumeration(["accepted", "rejected", "fixed"])),
    reviewed: types.maybeNull(types.boolean),
    annotated: types.maybeNull(types.boolean),
  })
  .views((self) => ({
    get firstName() {
      return self.user.firstName;
    },
    get lastName() {
      return self.user.lastName;
    },
    get username() {
      return self.user.username;
    },
    get email() {
      return self.user.email;
    },
    get lastActivity() {
      return self.user.lastActivity;
    },
    get avatar() {
      return self.user.avatar;
    },
    get initials() {
      return self.user.initials;
    },
    get fullName() {
      return self.user.fullName;
    },
    get displayName() {
      return self.user.displayName;
    },
  }))
  .preProcessSnapshot((sn) => {
    // Bare user id, e.g. `annotators: [5]`
    if (typeof sn === "number" || typeof sn === "string") {
      return { id: sn, user: { id: sn }, annotated: true, review: null, reviewed: false };
    }

    const { user_id, user: nestedUser, annotated, review, reviewed, ...flatProfile } = sn;
    const nested = asObject(nestedUser);
    // Django puts the profile either next to `user_id` (annotators, updated_by) or nested
    // in `user` (annotation `completed_by`); whichever is there stays inside the chip.
    const profile = { ...flatProfile, ...(nested ?? {}) };
    const id = user_id ?? sn.id ?? profile.id ?? (typeof nestedUser === "number" ? nestedUser : undefined);

    return {
      id,
      user: { ...profile, id: profile.id ?? id },
      annotated,
      review,
      reviewed,
    };
  });
