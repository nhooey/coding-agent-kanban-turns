// The kanban turn-response protocol's checkable rules. Generated from plugin/spec/kanban.yaml by plugin/tools/spec/compile.ts: edit the spec and run spec-build, never this file.

export const SPEC = {
  "lists": {
    "done": {
      "header": "Done",
      "glyph": "✅",
      "rolls-up": false,
      "settled-by": "none",
      "settling-words": {},
      "feedback": "none"
    },
    "pending": {
      "header": "Pending",
      "glyph": "🚧",
      "rolls-up": true,
      "settled-by": "none",
      "settling-words": {},
      "feedback": "none"
    },
    "logged": {
      "header": "Logged",
      "glyph": "📝",
      "rolls-up": false,
      "settled-by": "none",
      "settling-words": {},
      "feedback": "none"
    },
    "waiting": {
      "header": "Waiting",
      "glyph": "⏳",
      "rolls-up": true,
      "settled-by": "report",
      "settling-words": {},
      "feedback": "none"
    },
    "answers": {
      "header": "Answers",
      "glyph": "❓",
      "rolls-up": false,
      "settled-by": "none",
      "settling-words": {},
      "feedback": "none"
    },
    "authorizations": {
      "header": "Authorizations",
      "glyph": "🔑",
      "rolls-up": true,
      "settled-by": "none",
      "settling-words": {},
      "feedback": "none"
    },
    "review": {
      "header": "Review",
      "glyph": "🔍",
      "rolls-up": true,
      "settled-by": "merged-pull-request",
      "settling-words": {},
      "feedback": "none"
    },
    "todo": {
      "header": "Todo",
      "glyph": "👉",
      "rolls-up": true,
      "settled-by": "settling-word",
      "settling-words": {
        "done": "settles it, the person having done it",
        "skip": "settles it, the person not doing it"
      },
      "feedback": "settling-words"
    },
    "decide": {
      "header": "Decide",
      "glyph": "🧠",
      "rolls-up": true,
      "settled-by": "answer",
      "settling-words": {},
      "feedback": "options"
    }
  },
  "item": {
    "kinds": {
      "task": {
        "glyph": "☐",
        "states": [
          "open",
          "active",
          "closed"
        ],
        "outcomes": [
          "done",
          "dropped",
          "failed",
          "transferred",
          "superseded",
          "withdrawn"
        ],
        "words": "note"
      },
      "question": {
        "glyph": "?",
        "states": [
          "open",
          "closed"
        ],
        "outcomes": [
          "answered",
          "assumed",
          "withdrawn",
          "superseded"
        ],
        "words": "answer"
      }
    },
    "presets": {
      "decision": {
        "kind": "question",
        "glyph": "🧠",
        "defaults": {
          "owner": "user"
        }
      },
      "approval": {
        "kind": "question",
        "glyph": "🔑",
        "defaults": {
          "owner": "user",
          "response": {
            "picks": "one",
            "options": [
              {
                "letter": "A",
                "name": "Yes"
              },
              {
                "letter": "B",
                "name": "No"
              }
            ]
          }
        },
        "requires": {
          "any-of": [
            "about",
            "frees",
            "refused"
          ]
        }
      },
      "review": {
        "kind": "task",
        "glyph": "🔍",
        "defaults": {
          "owner": "user"
        },
        "requires": [
          "about"
        ]
      }
    },
    "fields": {
      "id": "id",
      "kind": "kind",
      "preset": "preset",
      "summary": "text",
      "body": "text",
      "raised-by": "actor",
      "raised-in": "turn",
      "owner": "actor",
      "state": "state",
      "resolution": "resolution",
      "response": "response",
      "urgency": [
        "now",
        "turn-end"
      ],
      "refused": "text",
      "links": "links"
    },
    "id-mark": "#",
    "states": {
      "open": {
        "mark": "○",
        "category": "open"
      },
      "active": {
        "mark": "◐",
        "category": "open"
      },
      "closed": {
        "mark": "●",
        "category": "closed"
      }
    },
    "outcomes": {
      "done": {
        "payload": "none"
      },
      "dropped": {
        "payload": "none"
      },
      "failed": {
        "payload": "text"
      },
      "transferred": {
        "payload": "link"
      },
      "superseded": {
        "payload": "item"
      },
      "answered": {
        "payload": "answer"
      },
      "assumed": {
        "payload": "answer"
      },
      "withdrawn": {
        "payload": "none"
      }
    },
    "actors": [
      "user",
      "agent",
      "external"
    ],
    "person": "user",
    "observer": "external",
    "events": {
      "raise": {
        "from": [],
        "to": "open",
        "by": [
          "any"
        ],
        "args": {
          "supersedes": "items",
          "frees": "items"
        },
        "effects": [
          "create",
          {
            "link-to": "supersedes",
            "rel": "supersedes"
          },
          {
            "link-from": "frees",
            "rel": "blocked-by"
          }
        ]
      },
      "start": {
        "from": [
          "open"
        ],
        "to": "active",
        "by": [
          "owner"
        ]
      },
      "pause": {
        "from": [
          "active"
        ],
        "to": "open",
        "by": [
          {
            "role": "owner",
            "when": {
              "actor": [
                "agent"
              ]
            }
          }
        ]
      },
      "assign": {
        "from": [
          "open",
          "active"
        ],
        "to": "open",
        "by": [
          "owner",
          "raiser",
          "user"
        ],
        "args": {
          "owner": "actor"
        },
        "effects": [
          {
            "set": "owner"
          }
        ]
      },
      "resolve": {
        "from": [
          "open",
          "active"
        ],
        "to": "closed",
        "by": [
          {
            "role": "owner",
            "when": {
              "actor": [
                "agent"
              ]
            }
          },
          {
            "role": "user",
            "when": {
              "outcome": [
                "done",
                "dropped",
                "answered"
              ]
            }
          },
          {
            "role": "observer",
            "when": {
              "kind": [
                "task"
              ]
            }
          },
          {
            "role": "raiser",
            "when": {
              "kind": [
                "task"
              ],
              "outcome": [
                "done"
              ],
              "evidence": true
            }
          }
        ],
        "when": {
          "outcome": [
            "done",
            "dropped",
            "failed",
            "transferred",
            "answered"
          ]
        },
        "args": {
          "outcome": "outcome",
          "payload": "payload",
          "words": "words",
          "cites": "evidence"
        },
        "effects": [
          {
            "close-with": "outcome"
          },
          "note"
        ]
      },
      "assume": {
        "from": [
          "open"
        ],
        "to": "closed",
        "by": [
          {
            "role": "raiser",
            "when": {
              "actor": [
                "agent"
              ]
            }
          }
        ],
        "when": {
          "kind": [
            "question"
          ],
          "has-default": true
        },
        "effects": [
          {
            "close": "assumed"
          }
        ]
      },
      "withdraw": {
        "from": [
          "open",
          "active"
        ],
        "to": "closed",
        "by": [
          {
            "role": "raiser",
            "when": {
              "actor": [
                "agent"
              ]
            }
          },
          {
            "role": "user",
            "when": {
              "kind": [
                "question"
              ]
            }
          }
        ],
        "args": {
          "words": "words"
        },
        "effects": [
          {
            "close": "withdrawn"
          },
          "note"
        ]
      },
      "reopen": {
        "from": [
          "closed"
        ],
        "to": "open",
        "by": [
          "user",
          {
            "role": "owner",
            "when": {
              "actor": [
                "agent"
              ],
              "kind": [
                "task"
              ]
            }
          }
        ],
        "effects": [
          {
            "unset": "resolution"
          }
        ]
      },
      "link": {
        "from": [
          "open",
          "active"
        ],
        "by": [
          {
            "role": "raiser",
            "when": {
              "actor": [
                "agent"
              ]
            }
          },
          {
            "role": "owner",
            "when": {
              "actor": [
                "agent"
              ]
            }
          }
        ],
        "args": {
          "link": "link"
        },
        "effects": [
          "link"
        ]
      },
      "note": {
        "from": [
          "open",
          "active"
        ],
        "by": [
          {
            "role": "any",
            "when": {
              "actor": [
                "agent",
                "external"
              ]
            }
          },
          "user"
        ],
        "args": {
          "words": "words"
        },
        "effects": [
          "note"
        ]
      },
      "keep": {
        "from": [
          "open",
          "active"
        ],
        "by": [
          {
            "role": "raiser",
            "when": {
              "actor": [
                "agent"
              ]
            }
          }
        ],
        "args": {
          "words": "words"
        },
        "effects": [
          "keep",
          "note"
        ]
      },
      "edit": {
        "from": [
          "open",
          "active"
        ],
        "by": [
          {
            "role": "raiser",
            "when": {
              "actor": [
                "agent"
              ]
            }
          }
        ],
        "args": {
          "summary": "text",
          "body": "text",
          "options": "options",
          "default": "letter"
        },
        "effects": [
          {
            "set": "summary",
            "optional": true
          },
          {
            "set": "body",
            "optional": true
          },
          "options",
          "keep"
        ]
      },
      "reassess": {
        "scope": "session",
        "to": "closed",
        "by": [
          "user"
        ],
        "covers": {
          "category": "open",
          "raised-by": "agent",
          "watched": false
        },
        "effects": [
          {
            "close": "withdrawn"
          }
        ]
      },
      "observe": {
        "from": [
          "open",
          "active"
        ],
        "by": [
          "observer"
        ],
        "args": {
          "target": "target",
          "status": "status"
        },
        "effects": [
          "watch"
        ]
      },
      "record": {
        "from": [],
        "to": "closed",
        "by": [
          {
            "role": "raiser",
            "when": {
              "actor": [
                "external"
              ]
            }
          }
        ],
        "when": {
          "kind": [
            "question"
          ]
        },
        "args": {
          "payload": "payload",
          "cites": "evidence"
        },
        "effects": [
          "create",
          {
            "close": "answered"
          }
        ]
      }
    },
    "relations": {
      "blocked-by": {
        "to": [
          "item",
          "entity",
          "artefact"
        ],
        "acyclic": true,
        "inverse": "frees",
        "released": "after"
      },
      "supersedes": {
        "to": [
          "item"
        ],
        "acyclic": true,
        "by": [
          "raiser",
          "user"
        ],
        "closes": {
          "state": "closed",
          "outcome": "superseded"
        }
      },
      "about": {
        "to": [
          "entity",
          "artefact"
        ]
      }
    },
    "targets": {
      "shell": {
        "of": "entity",
        "form": "shell:<id>",
        "source": "shell",
        "statuses": {
          "running": {
            "category": "open"
          },
          "completed": {
            "category": "closed",
            "unblocks": true
          },
          "failed": {
            "category": "closed",
            "unblocks": true,
            "warns": true
          },
          "killed": {
            "category": "closed",
            "reads": [
              "killed",
              "stopped",
              "cancelled"
            ],
            "unblocks": true,
            "warns": true
          }
        }
      },
      "workflow": {
        "of": "entity",
        "form": "workflow:<id>",
        "source": "workflow",
        "statuses": {
          "running": {
            "category": "open"
          },
          "completed": {
            "category": "closed",
            "unblocks": true
          },
          "failed": {
            "category": "closed",
            "unblocks": true,
            "warns": true
          },
          "killed": {
            "category": "closed",
            "reads": [
              "killed",
              "stopped",
              "cancelled"
            ],
            "unblocks": true,
            "warns": true
          }
        }
      },
      "agent": {
        "of": "entity",
        "form": "agent:<id>",
        "source": "agent",
        "statuses": {
          "pending": {
            "category": "open"
          },
          "running": {
            "category": "open"
          },
          "waiting": {
            "category": "open"
          },
          "idle": {
            "category": "open"
          },
          "completed": {
            "category": "closed",
            "unblocks": true
          },
          "failed": {
            "category": "closed",
            "unblocks": true,
            "warns": true
          },
          "killed": {
            "category": "closed",
            "reads": [
              "killed",
              "stopped",
              "cancelled"
            ],
            "unblocks": true,
            "warns": true
          }
        }
      },
      "monitor": {
        "of": "entity",
        "form": "monitor:<id>",
        "source": "monitor",
        "statuses": {
          "running": {
            "category": "open"
          },
          "fired": {
            "category": "closed",
            "reads": [
              "event"
            ],
            "unblocks": true
          },
          "expired": {
            "category": "closed",
            "reads": [
              "[Monitor expired"
            ],
            "unblocks": true
          },
          "stopped": {
            "category": "closed",
            "reads": [
              "stopped",
              "killed",
              "cancelled"
            ]
          }
        }
      },
      "wakeup": {
        "of": "entity",
        "form": "wakeup:<id>",
        "source": "wakeup",
        "statuses": {
          "scheduled": {
            "category": "open",
            "reads": [
              "ScheduleWakeup"
            ]
          },
          "fired": {
            "category": "closed",
            "reads": [
              "schedule_wakeup"
            ],
            "unblocks": true
          },
          "stopped": {
            "category": "closed"
          }
        }
      },
      "session": {
        "of": "entity",
        "form": "session:<id>",
        "source": "session"
      },
      "branch": {
        "of": "artefact",
        "form": "branch:<id>",
        "source": "branch"
      },
      "github": {
        "of": "artefact",
        "form": "github:<owner>/<repo>#<number>",
        "source": "pull-request",
        "statuses": {
          "open": {
            "category": "open",
            "reads": [
              "OPEN"
            ]
          },
          "merged": {
            "category": "closed",
            "reads": [
              "MERGED"
            ],
            "unblocks": true,
            "resolves": {
              "rel": "about",
              "outcome": "done",
              "preset": "review"
            }
          },
          "closed": {
            "category": "closed",
            "reads": [
              "CLOSED"
            ],
            "warns": true,
            "resolves": {
              "rel": "about",
              "outcome": "dropped",
              "preset": "review"
            },
            "undone-by": [
              "open",
              "merged"
            ]
          }
        }
      },
      "ci": {
        "of": "artefact",
        "form": "ci:<owner>/<repo>/<run>",
        "source": "ci-run",
        "statuses": {
          "running": {
            "category": "open",
            "reads": [
              "queued",
              "in_progress",
              "waiting",
              "requested",
              "pending"
            ]
          },
          "passed": {
            "category": "closed",
            "reads": [
              "success"
            ],
            "unblocks": true
          },
          "failed": {
            "category": "closed",
            "reads": [
              "failure",
              "cancelled",
              "timed_out",
              "startup_failure",
              "action_required"
            ],
            "unblocks": true,
            "warns": true
          }
        }
      },
      "task": {
        "of": "record",
        "form": "task:<id>",
        "source": "task",
        "statuses": {
          "pending": {
            "category": "open"
          },
          "in-progress": {
            "category": "open",
            "reads": [
              "in_progress"
            ]
          },
          "completed": {
            "category": "closed"
          },
          "deleted": {
            "category": "closed"
          }
        }
      }
    },
    "derived": {
      "blocked": {
        "category": "open",
        "any-link": "blocked-by",
        "target": "open"
      },
      "ready": {
        "state": "open",
        "blocked": false
      },
      "new": {
        "raised-in": "latest-turn"
      },
      "stale": {
        "owner": "external",
        "watch": "silent"
      },
      "watched": {
        "watch": "any"
      },
      "queued": {
        "pending-event": "accepted"
      },
      "reassessing": {
        "category": "open",
        "covered-by": "reassess",
        "turn": "running",
        "unless": "keep"
      },
      "blocks-agent": {
        "category": "open",
        "linked-from": {
          "rel": "blocked-by",
          "owner": "agent",
          "category": "open"
        }
      }
    },
    "invariants": {
      "unwatched": {
        "of": {
          "category": "open",
          "owner": "external"
        },
        "needs": {
          "watch": "linked"
        }
      }
    },
    "facets": {
      "owner": {
        "of": "owner",
        "by": "class",
        "values": [
          "user",
          "agent",
          "external"
        ]
      },
      "state": {
        "of": "state"
      },
      "kind": {
        "of": "kind"
      },
      "preset": {
        "of": "preset"
      },
      "turn": {
        "of": "raised-in",
        "order": "newest-first"
      },
      "urgency": {
        "of": "urgency"
      },
      "blocked": {
        "of": "blocked"
      },
      "queued": {
        "of": "queued"
      }
    },
    "controls": {
      "done": {
        "event": "resolve",
        "args": {
          "outcome": "done"
        },
        "word": "done"
      },
      "skip": {
        "event": "resolve",
        "args": {
          "outcome": "dropped"
        },
        "word": "skip"
      },
      "start": {
        "event": "start",
        "word": "start"
      },
      "withdraw": {
        "event": "withdraw",
        "word": "withdraw"
      },
      "hand-over": {
        "event": "assign",
        "args": {
          "owner": "agent"
        },
        "word": "to agent"
      },
      "reopen": {
        "event": "reopen",
        "word": "reopen"
      },
      "note": {
        "event": "note",
        "form": "words",
        "when": {
          "kind": [
            "task"
          ]
        }
      },
      "reassess": {
        "event": "reassess",
        "command": "reassess"
      }
    },
    "special": {
      "options": {
        "field": "response",
        "reason": "each option of a question is a target of its own, so its resolve draws one control per option"
      },
      "blocks-agent": {
        "reason": "an item that blocks the agent costs the most to leave, so it sorts first in its node"
      },
      "reassessing": {
        "reason": "an item a pending reassess covers needs no action until it completes, so it has no controls and sits under one node ahead of the person's order"
      }
    }
  },
  "item-tool": {
    "name": "kanban_item",
    "actor": "agent:main"
  },
  "options": {
    "pro": "➕",
    "con": "➖",
    "kinds": {
      "radio": {
        "picks": "one",
        "glyph": "🔘"
      },
      "checkbox": {
        "picks": "any",
        "glyph": "🔲"
      }
    }
  },
  "commands": {
    "names": {
      "reassess": {
        "synonyms": [
          "recheck",
          "regenerate",
          "recalculate"
        ],
        "from-last-line": true
      },
      "open": {
        "synonyms": [
          "pending",
          "restate"
        ],
        "from-last-line": false
      }
    },
    "unique-prefix-runs": true,
    "trailing-punctuation": ".,;:!",
    "skill-commands": [
      "coding-agent-kanban-turn-responses",
      "reply-block"
    ]
  },
  "skill": {
    "name": "coding-agent-kanban-turn-responses"
  },
  "reference": {
    "turn-id": {
      "length": 8,
      "shortest": 6,
      "alphabet": "0123456789abcdef"
    },
    "ordinal": {
      "digits": "0123456789"
    },
    "letters": {
      "first": "A",
      "last": "Z",
      "after": ".",
      "braces": {
        "open": "{",
        "close": "}"
      },
      "separator": ","
    },
    "word": " ",
    "note": ":",
    "context": {
      "open": "(",
      "close": ")"
    },
    "question": "?",
    "turn-after": [
      "of",
      "from"
    ],
    "separators": [
      ",",
      ";",
      "/"
    ],
    "fences": {
      "opens": [
        "```",
        "~~~"
      ],
      "indent": 3,
      "tab-stop": 4,
      "inline-code": "`",
      "containers": {
        "bullets": [
          "-",
          "*",
          "+"
        ],
        "ordered": {
          "digits": "0123456789",
          "after": [
            ".",
            ")"
          ]
        },
        "quote": ">"
      }
    }
  },
  "frees": {
    "label": "Frees",
    "separator": ","
  },
  "subject": {
    "alphabet": "0123456789abcdefghijklmnopqrstuvwxyz",
    "words-kept": 3,
    "stop-words": [
      "a",
      "an",
      "and",
      "at",
      "by",
      "for",
      "from",
      "in",
      "is",
      "its",
      "of",
      "on",
      "the",
      "to",
      "with"
    ],
    "entry": {
      "label": "entry",
      "words": [
        "entry",
        "entries"
      ],
      "digits": {
        "fewest": 3,
        "most": 4
      }
    },
    "branch": {
      "label": "branch",
      "separator": "-",
      "fewest-words": 2
    }
  },
  "roll-up": {
    "glyph": "📌",
    "header": "Outstanding from previous turns",
    "count-label": "Outstanding",
    "count-separator": " · ",
    "interval": {
      "most-minutes": 30,
      "times": 5,
      "turns": 5
    }
  },
  "tag": {
    "glyph": "🔖",
    "digits": "₀₁₂₃₄₅₆₇₈₉",
    "minus": "₋"
  },
  "characters": {
    "header-underline": "▔",
    "roll-up-underline": "━",
    "topic-underline": "═",
    "separator": "⠀"
  },
  "command-markers": {
    "glyphs": {
      "terminal": "💻",
      "agent": "✴️"
    },
    "prompt": "❯"
  }
} as const;

/** The spec's type: deeply readonly, each value its literal. */
export type Spec = typeof SPEC;
