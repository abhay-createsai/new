(function (root) {
  "use strict";

  var START_DATE = [2026, 11, 12];
  var NDAYS = 22;
  var ORDER = ["DS", "DSA", "OOPs", "DE", "Python", "UHV"];

  var SUBJ = {
    DS: {
      name: "Discrete Structure",
      code: "CST-002",
      rank: 1,
      exam: [2026, 11, 28],
      units: [
        { n: 1, short: "Sets & Logic", title: "Set Theory and Functions", topics: ["Sets, set operations, algebra of sets", "Combination of sets, duality", "Finite and infinite sets, classes of sets, power sets, multisets", "Cartesian product", "Relations: representation and types, binary relations", "Equivalence relations and partitions", "Mathematical induction", "Functions and their types: composition, cardinality, inverse", "Injective, surjective and bijective functions", "Logic and proofs"] },
        { n: 2, short: "Lattices & Prop.", title: "Propositional Calculus and Lattices", topics: ["Basic operations: AND, OR, NOT", "Truth value of a compound statement", "Propositions, tautologies and contradictions", "Partial ordering relations and lattices", "Posets and lattices as posets", "Properties of lattices as algebraic systems", "Sublattices and special lattices"] },
        { n: 3, short: "Recurrence", title: "Combinations and Recurrence", topics: ["Basics of counting", "Pigeonhole principle", "Permutations and combinations", "Principle of inclusion and exclusion", "Linear recurrence relations with constant coefficients", "Homogeneous and particular solutions", "Total solution using generating functions"] },
        { n: 4, short: "Groups & Rings", title: "Algebraic Structures", topics: ["Definition and elementary properties", "Monoid, submonoid and semigroup", "Groups and rings", "Homomorphism, isomorphism and automorphism", "Subgroups and normal subgroups", "Cyclic groups", "Integral domain and fields", "Rings and division ring"] },
        { n: 5, short: "Graphs & Trees", title: "Graphs and Trees", topics: ["Directed and undirected graphs", "Homomorphic and isomorphic graphs", "Subgraphs, cut points and bridges", "Multigraph and weighted graphs", "Paths, circuits and shortest path in a weighted graph", "Eulerian path and circuits", "Hamilton paths and circuits", "Planar graphs and Euler's formula", "Trees and rooted trees", "Spanning trees and cut-sets", "Binary trees and their traversals"] }
      ]
    },
    DSA: {
      name: "Data Structures and Algorithms",
      code: "CST-003",
      rank: 2,
      exam: [2026, 11, 26],
      units: [
        { n: 1, short: "Complexity & Search", title: "Introduction and Searching", topics: ["Basic terminologies, elementary data organizations", "Data structure operations: insertion, deletion, traversal", "Analysis of an algorithm", "Asymptotic notations", "Time-space trade-off", "Linear search and its complexity", "Binary search and its complexity"] },
        { n: 2, short: "Stacks & Queues", title: "Stacks and Queues", topics: ["ADT Stack and its operations", "Stack algorithms and complexity analysis", "Applications of stacks", "Expression conversion and evaluation", "ADT queue", "Simple queue and circular queue", "Priority queue", "Operations on each type of queue"] },
        { n: 3, short: "Linked Lists", title: "Linked Lists", topics: ["Singly linked list: representation in memory", "Traversing and searching", "Insertion into and deletion from the list", "Linked representation of stack and queue", "Header nodes", "Doubly linked list and its operations", "Circular linked lists: all operations"] },
        { n: 4, short: "Trees & Graphs", title: "Trees and Graphs", topics: ["Basic tree terminology", "Binary tree and threaded binary tree", "Binary search tree", "AVL tree", "Tree operations and complexity", "Applications of binary trees", "B tree and B+ tree", "Graph terminologies and representations", "Graph search and traversal algorithms with complexity"] },
        { n: 5, short: "Sorting & Hash", title: "Sorting and Hashing", topics: ["Objective and properties of sorting algorithms", "Selection sort", "Bubble sort", "Insertion sort", "Quick sort", "Merge sort", "Heap sort", "Performance comparison among all methods", "Hashing: symbol table", "Hashing functions", "Collision-resolution techniques"] }
      ]
    },
    DE: {
      name: "Digital Electronics",
      code: "ECT-033",
      rank: 4,
      exam: [2026, 11, 23],
      units: [
        { n: 1, short: "K-Maps & Logic", title: "Minimization of Logic Functions", topics: ["Review of logic gates and Boolean algebra", "DeMorgan's theorem", "SOP and POS forms, canonical forms", "Don't care conditions", "K-maps up to 6 variables", "Quine-McClusky algorithm", "X-OR and X-NOR simplification of K-maps", "Binary codes and code conversion"] },
        { n: 2, short: "Combinational", title: "Combinational Circuits", topics: ["Half and full adders, subtractors", "Serial and parallel adders", "Code converters", "Comparators", "Decoders and encoders", "Multiplexers and de-multiplexer", "Parity checker, driver and multiplexed display", "BCD adder, barrel shifter and ALU"] },
        { n: 3, short: "Sequential / FSM", title: "Sequential Circuits", topics: ["Building blocks: S-R, JK and master-slave JK flip-flops", "Edge triggered flip-flops", "Ripple and synchronous counters", "Shift registers", "Finite state machines", "Design of synchronous FSM", "Algorithmic state machine charts", "Pulse train and pseudo random binary sequence generators", "Clock generation"] },
        { n: 4, short: "Logic Families", title: "Logic Families and Memories", topics: ["TTL NAND gate and specifications", "Noise margin, propagation delay, fan-in, fan-out", "Tri-state TTL, ECL and CMOS families and interfacing", "Memory elements", "Programmable logic devices and FPGA", "Logic implementation using programmable devices"] },
        { n: 5, short: "VHDL & VLSI", title: "VLSI Design Flow", topics: ["Design entry: schematic, FSM and HDL", "Different modelling styles in VHDL", "Data types and objects", "Dataflow, behavioral and structural modelling", "Synthesis and simulation", "VHDL constructs and code for combinational circuits", "VHDL constructs and code for sequential circuits"] }
      ]
    },
    OOPs: {
      name: "Object Oriented Programming",
      code: "CST-004",
      rank: 3,
      exam: [2027, 0, 2],
      units: [
        { n: 1, short: "C++ & Classes", title: "OOP Concepts", topics: ["Classes and objects, methods and messages", "Abstraction and encapsulation", "Inheritance, abstract classes, polymorphism", "Introduction to C++: classes and objects, structures, unions", "Friend functions, friend classes, inline functions", "Static class members, scope resolution operator", "Nested classes and local classes", "Passing objects to functions, returning objects, object assignment", "Arrays, pointers, references", "Dynamic allocation operators", "Arrays of objects, pointers to objects, type checking, this pointer", "Pointers to derived types and to class members"] },
        { n: 2, short: "Overloading & Ctor", title: "Function Overloading and Constructors", topics: ["Function overloading", "Constructors and parameterized constructors", "Copy constructors and overloading constructors", "Address of an overloaded function", "Default arguments and ambiguity", "Operator overloading: member operator function", "Operator overloading using friend function", "Overloading new and delete", "Overloading special operators and the comma operator"] },
        { n: 3, short: "Inheritance & Poly", title: "Inheritance and Polymorphism", topics: ["Base-class access control, protected members", "Inheriting multiple base classes", "Constructors, destructors and inheritance", "Granting access", "Virtual base classes", "Virtual functions and the virtual attribute", "Virtual functions and hierarchy", "Pure virtual functions", "Early vs late binding", "RTTI, casting operators, dynamic cast"] },
        { n: 4, short: "Templates & Exc.", title: "Templates and Exception Handling", topics: ["Generic functions", "Generic classes", "The typename and export keywords", "Power of templates", "Exception handling: fundamentals", "Handling derived class exceptions", "Exception handling options", "terminate(), unexpected() and uncaught_exception()", "exception and bad_exception classes", "Applying exception handling"] },
        { n: 5, short: "Streams & STL", title: "I/O System Basics", topics: ["Streams and formatted I/O", "File I/O: file classes and file operations", "Namespaces and the std namespace", "Standard Template Library: overview", "Container classes and general theory of operation", "Lists and the string class"] }
      ]
    },
    Python: {
      name: "Python Programming",
      code: "CST-005",
      rank: 0,
      exam: [2026, 11, 18],
      units: [
        { n: 1, short: "Syntax & Types", title: "Introduction and Syntax", topics: ["Features of Python", "Building blocks: identifiers, keywords, indentation, variables, comments", "Environment setup, IDE, running simple scripts", "Data types: numbers, string, tuples, lists, dictionary", "Declaration and use of datatypes, built-in functions"] },
        { n: 2, short: "Control Flow", title: "Operators and Control Flow", topics: ["Arithmetic, comparison and assignment operators", "Logical, bitwise, membership and identity operators", "Operator precedence", "Conditional statements: if, if..else, nested if", "Looping: while, for, nested loops", "Loop manipulation: continue, pass, break, else"] },
        { n: 3, short: "Lists & Dicts", title: "Data Structures in Python", topics: ["Strings: escape characters, special operations, formatting", "Raw and unicode strings, built-in string methods", "Lists: access, delete, update, operations, built-in functions", "Tuples: access, delete, update, operations, built-in functions", "Sets: access, delete, update, operations, built-in functions", "Dictionaries: access, delete, update, operations, built-in functions"] },
        { n: 4, short: "Functions & Mod.", title: "Functions, Modules and Packages", topics: ["Built-in functions: type and data conversion, math", "User-defined functions: definition, call, arguments, return", "Scope of variables: global and local", "Writing and importing modules", "Importing objects from modules, built-in modules", "Packages"] },
        { n: 5, short: "File Handling", title: "File Handling", topics: ["Opening files in different modes", "Accessing file contents with standard library functions", "Reading and writing files", "Closing, renaming and deleting files", "File related standard functions"] }
      ]
    },
    UHV: {
      name: "Universal Human Values",
      code: "AHT-008",
      rank: 0,
      exam: [2026, 11, 16],
      note: "The UHV syllabus has not been split into granular units yet.",
      units: [
        { n: 0, short: "Full Syllabus", title: "Whole subject", topics: ["Revise the full UHV syllabus"] }
      ]
    }
  };

  function U(s, u) { return { s: s, k: "unit", u: u }; }
  function F(s) { return { s: s, k: "full" }; }
  function Q(s) { return { s: s, k: "pyq" }; }

  var PLAN = [
    [U("DE", 2), U("DS", 4), U("DSA", 3)],
    [U("DE", 2), U("DS", 4), U("DSA", 2)],
    [U("DSA", 2), U("DS", 3), U("DE", 3)],
    [F("UHV"), U("DSA", 2), U("DS", 3)],
    [U("DE", 3), U("DS", 1)],
    [F("Python"), U("DS", 1)],
    [U("DSA", 4), U("DS", 2)],
    [U("DSA", 4), U("DS", 2)],
    [U("DE", 4)],
    [U("DE", 4), U("DE", 5)],
    [U("DE", 2), U("DE", 3)],
    [U("DSA", 1)],
    [Q("DSA")],
    [Q("DSA")],
    [U("DS", 5)],
    [Q("DS")],
    [F("OOPs")], [F("OOPs")], [F("OOPs")], [F("OOPs")], [F("OOPs")],
    []
  ];

  var data = { START_DATE: START_DATE, NDAYS: NDAYS, ORDER: ORDER, SUBJ: SUBJ, PLAN: PLAN };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = data;
  } else {
    root.__SYLLABUS__ = data;
  }
})(typeof window !== "undefined" ? window : globalThis);
