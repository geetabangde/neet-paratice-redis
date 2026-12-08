"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { notificationsData } from "@/data/notifications";
import { useCollection, type Collection } from "@/hooks/use-collection";
import { fetchModules } from "@/lib/modules-api";
import { fetchPayments, NO_PAYMENTS, type PaymentTotals } from "@/lib/payments-api";
import { fetchPlans } from "@/lib/plans-api";
import { fetchQuestionCounts } from "@/lib/questions-api";
import { fetchResults } from "@/lib/results-api";
import { fetchStudents } from "@/lib/students-api";
import { fetchSubjects } from "@/lib/subjects-api";
import { fetchTests } from "@/lib/tests-api";
import { fetchTopics } from "@/lib/topics-api";
import type {
  AdminNotification,
  MockTest,
  Module,
  Payment,
  Plan,
  QuestionCounts,
  Student,
  Subject,
  TestResult,
  Topic,
} from "@/types";

// All admin data in one place. It starts from the dummy data in src/data and lives in React
// state, so adds, edits and deletes show up on every page until the browser is refreshed.
// When the backend exists, this is the one file that changes: it will load and save through
// the API instead of keeping the lists in state.
// The questions are the exception: the question bank can be very large, so it is not kept here. The Question Bank page asks the
// server for one page at a time (search and filters included), and the store keeps only the question counts.
const NO_QUESTIONS: QuestionCounts = { total: 0, published: 0, draft: 0, bySubject: {}, byTopic: {} };

interface AdminStore {
  students: Collection<Student>;
  // Subjects, topics, questions, tests and plans live in the database. They load when the admin opens the panel.
  subjects: Collection<Subject>;
  modules: Collection<Module>;
  contentStatus: "loading" | "ready" | "error";
  reloadContent: () => void;
  topics: Collection<Topic>;
  // Totals per subject and topic, for the dashboard and the subject pages
  questionCounts: QuestionCounts;
  // Asks the server for the counts again (after a question is saved, deleted or imported)
  refreshQuestionCounts: () => void;
  tests: Collection<MockTest>;
  plans: Collection<Plan>;
  notifications: Collection<AdminNotification>;
  // Read-only lists
  results: TestResult[];
  payments: Payment[];
  // Counted by the server over every payment, also the older ones that are not in the list above
  paymentTotals: PaymentTotals;
  // Deleting also removes everything that belongs to the item
  removeSubject: (id: string) => void;
  removeModule: (id: string) => void;
  removeTopic: (id: string) => void;
  removeQuestion: () => void;
}

const StoreContext = createContext<AdminStore | null>(null);

export function AdminStoreProvider({ children }: { children: ReactNode }) {
  const students = useCollection<Student>([]);
  const { setItems: setStudents } = students;
  const subjects = useCollection<Subject>([]);
  const [contentStatus, setContentStatus] = useState<"loading" | "ready" | "error">("loading");
  const [contentAttempt, setContentAttempt] = useState(0);
  const { setItems: setSubjects } = subjects;
  const modules = useCollection<Module>([]);
  const { setItems: setModules } = modules;
  const topics = useCollection<Topic>([]);
  const { setItems: setTopics } = topics;
  const [questionCounts, setQuestionCounts] = useState<QuestionCounts>(NO_QUESTIONS);
  const tests = useCollection<MockTest>([]);
  const { setItems: setTests } = tests;
  const plans = useCollection<Plan>([]);
  const { setItems: setPlans } = plans;
  const [results, setResults] = useState<TestResult[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [paymentTotals, setPaymentTotals] = useState<PaymentTotals>(NO_PAYMENTS);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const [result, modulesResult, topicsResult, countsResult, testsResult, plansResult, studentsResult, resultsResult, paymentsResult] = await Promise.all([
        fetchSubjects(),
        fetchModules(),
        fetchTopics(),
        fetchQuestionCounts(),
        fetchTests(),
        fetchPlans(),
        fetchStudents(),
        fetchResults(),
        fetchPayments(),
      ]);
      if (cancelled) return;
      if (result.ok && modulesResult.ok && topicsResult.ok && countsResult.ok && testsResult.ok && plansResult.ok && studentsResult.ok && resultsResult.ok && paymentsResult.ok) {
        setSubjects(result.data);
        setModules(modulesResult.data);
        setTopics(topicsResult.data);
        setQuestionCounts(countsResult.data);
        setTests(testsResult.data);
        setPlans(plansResult.data);
        setStudents(studentsResult.data);
        setResults(resultsResult.data);
        setPayments(paymentsResult.data.payments);
        setPaymentTotals(paymentsResult.data.totals);
        setContentStatus("ready");
      } else {
        setContentStatus("error");
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [setSubjects, setModules, setTopics, setTests, setPlans, setStudents, contentAttempt]);

  const reloadContent = useCallback(() => {
    setContentStatus("loading");
    setContentAttempt((value) => value + 1);
  }, []);
  const notifications = useCollection(notificationsData);

  // Reads the totals again from the server. A newer answer wins if two are asked for close together.
  const countsRequest = useRef(0);
  const refreshQuestionCounts = useCallback(() => {
    const request = ++countsRequest.current;
    void fetchQuestionCounts().then((result) => {
      if (result.ok && request === countsRequest.current) setQuestionCounts(result.data);
    });
  }, []);

  // The tests have their own questions, so deleting QBank questions, topics, modules or subjects never touches a test.
  // The database removes the questions of a deleted topic, module or subject, so the counts are asked from the server again.
  const removeQuestion = () => {
    refreshQuestionCounts();
  };

  const removeTopic = (id: string) => {
    topics.remove(id);
    refreshQuestionCounts();
  };

  const removeModule = (id: string) => {
    modules.remove(id);
    topics.setItems((prev) => prev.filter((t) => t.moduleId !== id));
    refreshQuestionCounts();
  };

  const removeSubject = (id: string) => {
    subjects.remove(id);
    modules.setItems((prev) => prev.filter((m) => m.subjectId !== id));
    topics.setItems((prev) => prev.filter((t) => t.subjectId !== id));
    refreshQuestionCounts();
  };

  const value: AdminStore = {
    students,
    subjects,
    modules,
    contentStatus,
    reloadContent,
    topics,
    questionCounts,
    refreshQuestionCounts,
    tests,
    plans,
    notifications,
    results,
    payments,
    paymentTotals,
    removeSubject,
    removeModule,
    removeTopic,
    removeQuestion,
  };

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useAdminStore(): AdminStore {
  const store = useContext(StoreContext);
  if (!store) throw new Error("useAdminStore must be used inside <AdminStoreProvider>");
  return store;
}
