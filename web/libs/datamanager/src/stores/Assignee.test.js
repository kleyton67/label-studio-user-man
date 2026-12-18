import { getParent, types } from "mobx-state-tree";
import { Assignee } from "./Assignee";
import { User } from "./Users";

describe("Assignee preProcessSnapshot (FIT-1658)", () => {
  let ff;

  beforeEach(() => {
    ff = mockFF();
    ff.setup();
  });

  afterEach(() => {
    ff.reset();
  });

  it("embeds flat profile fields from API payload", () => {
    const row = Assignee.create({
      user_id: 42,
      id: 42,
      first_name: "Sam",
      last_name: "",
      email: "sam@example.com",
      username: "sam",
      last_activity: "",
      avatar: null,
      initials: "S",
      annotated: true,
      review: null,
      reviewed: false,
    });

    expect(row.email).toBe("sam@example.com");
    expect(row.firstName).toBe("Sam");
  });

  it("embeds nested user object when API provides user", () => {
    const row = Assignee.create({
      id: 9,
      user: {
        id: 9,
        first_name: "Rae",
        email: "rae@example.com",
        last_name: "Lee",
        username: "rae",
        lastActivity: "",
        avatar: null,
        initials: "RL",
      },
      annotated: true,
      review: null,
      reviewed: false,
    });

    expect(row.email).toBe("rae@example.com");
  });
});

describe("Assignee never resolves users by reference", () => {
  // The tasks payload embeds one User node per row, so a user id is duplicated across the
  // tree. A reference is then ambiguous and MST throws while the snapshot is applied, which
  // takes down the whole Data Manager tab.
  const Task = types.model("Task", {
    id: types.identifierNumber,
    annotators: types.optional(types.array(Assignee), []),
    reviewers: types.optional(types.array(Assignee), []),
    updated_by: types.optional(types.array(Assignee), []),
  });
  const Root = types.model("Root", {
    users: types.optional(types.array(User), []),
    taskStore: types.model({ list: types.optional(types.array(Task), []) }),
  });

  const profile = (id) => ({
    user_id: id,
    id,
    first_name: `User${id}`,
    last_name: "",
    username: `user${id}`,
    last_activity: "2026-12-18T00:00:00Z",
    avatar: null,
    email: `user${id}@example.com`,
    initials: `U${id}`,
  });

  it("loads a page where the same annotator is embedded in every row", () => {
    const list = Array.from({ length: 30 }, (_, index) => ({
      id: 100 + index,
      annotators: [profile(5)],
      updated_by: index === 0 ? [{ user_id: 5 }] : [],
    }));

    expect(() => Root.create({ users: [], taskStore: { list } })).not.toThrow();

    const root = Root.create({ users: [], taskStore: { list } });
    expect(root.taskStore.list[0].updated_by[0].id).toBe(5);
    expect(root.taskStore.list[0].annotators[0].fullName).toBe("User5");
  });

  it("keeps chips that arrive with only an id", () => {
    const root = Root.create({
      users: [],
      taskStore: {
        list: [
          {
            id: 100,
            annotators: [profile(7)],
            reviewers: [{ id: 5, annotated: false, review: null }],
            updated_by: [{ user_id: 5 }],
          },
        ],
      },
    });

    const task = root.taskStore.list[0];
    expect(task.updated_by[0].email).toBe("");
    expect(task.reviewers[0].displayName).toBe("");
  });

  it("accepts bare user ids and a user nested as an id", () => {
    expect(Assignee.create(5).user.id).toBe(5);
    expect(Assignee.create({ user: 5, annotated: true }).user.id).toBe(5);
  });

  it("keeps the user inside the chip instead of pointing at one elsewhere in the tree", () => {
    const row = Assignee.create({ user_id: 5, email: "sam@example.com" });

    expect(getParent(row.user)).toBe(row);
    expect(row.user.email).toBe("sam@example.com");
  });

  it("embeds users that have no name or email", () => {
    const anonymous = { ...profile(5), first_name: "", username: "", email: "" };

    expect(() =>
      Root.create({
        users: [],
        taskStore: {
          list: [
            { id: 100, annotators: [anonymous], updated_by: [{ user_id: 5 }] },
            { id: 101, annotators: [anonymous], updated_by: [] },
          ],
        },
      }),
    ).not.toThrow();
  });

  it("keeps the embedded user in the snapshot so it survives a reload", () => {
    const root = Root.create({
      users: [],
      taskStore: { list: [{ id: 100, annotators: [profile(5)], updated_by: [] }] },
    });
    const snapshot = JSON.parse(JSON.stringify(root.taskStore.list[0]));

    expect(snapshot.annotators[0].user.email).toBe("user5@example.com");
    expect(() => Root.create({ users: [], taskStore: { list: [snapshot] } })).not.toThrow();
  });
});
