import { expect } from 'chai';
import 'mocha';
import sinon from 'sinon';

import {
  ElectronBlocker,
  Resources,
  fromElectronDetails,
  getHostnameHashesFromLabelsBackward,
} from '../src/index.js';

describe('#fromElectronDetails', () => {
  const baseRequest: Electron.OnBeforeRequestListenerDetails = {
    id: 0,
    method: 'GET',
    referrer: 'https://sub.source.com',
    resourceType: 'script',
    timestamp: 0,
    uploadData: [],
    url: 'https://sub.url.com',
  };

  it('gets sourceUrl from referrer', () => {
    expect(fromElectronDetails(baseRequest)).to.deep.include({
      sourceHostnameHashes: getHostnameHashesFromLabelsBackward('sub.source.com', 'source.com'),
    });
  });

  it('gets type from resourceType', () => {
    expect(fromElectronDetails(baseRequest)).to.deep.include({
      type: 'script',
    });
  });

  it('gets url from url', () => {
    expect(fromElectronDetails(baseRequest)).to.deep.include({
      domain: 'url.com',
      hostname: 'sub.url.com',
      url: 'https://sub.url.com',
    });
  });
});

describe('#constructor', () => {
  describe('mutationObserver', () => {
    it('defaults to true', () => {
      expect(new ElectronBlocker().config.enableMutationObserver).to.be.true;
      expect(new ElectronBlocker({}).config.enableMutationObserver).to.be.true;
    });

    it('can be set to false', () => {
      expect(
        new ElectronBlocker({ config: { enableMutationObserver: false } }).config
          .enableMutationObserver,
      ).to.be.false;
    });
  });
});

describe('#parse', () => {
  describe('mutationObserver', () => {
    it('defaults to true', () => {
      expect(ElectronBlocker.parse('').config.enableMutationObserver).to.be.true;
      expect(ElectronBlocker.parse('', {}).config.enableMutationObserver).to.be.true;
    });

    it('can be set to false', () => {
      expect(
        ElectronBlocker.parse('', { enableMutationObserver: false }).config.enableMutationObserver,
      ).to.be.false;
    });
  });
});

describe('#onInjectCosmeticFilters', () => {
  const createBlocker = () => {
    const blocker = ElectronBlocker.parse(
      [
        'a.test###ad',
        'a.test##+js(mark.js, ok)',
        'b.test###bad',
        'b.test##+js(mark.js, bad)',
      ].join('\n'),
    );
    blocker.resources = new Resources({
      scriptlets: [
        {
          name: 'mark.js',
          aliases: [],
          body: 'function mark() {}',
          dependencies: [],
          executionWorld: 'MAIN',
          requiresTrust: false,
        },
      ],
    });
    return blocker;
  };

  afterEach(() => {
    sinon.restore();
  });

  it('executes scriptlets on senderFrame with hostname guard and skips subframe insertCSS', async () => {
    const blocker = createBlocker();
    const sender = {
      isDestroyed: sinon.stub().returns(false),
      insertCSS: sinon.stub().resolves(''),
      executeJavaScript: sinon.stub().resolves(),
    };
    const subFrame = {
      isDestroyed: sinon.stub().returns(false),
      detached: false,
      url: 'https://a.test/frame',
      parent: {},
      executeJavaScript: sinon.stub().resolves(),
    };

    await blocker.onInjectCosmeticFilters(
      { sender, senderFrame: subFrame } as unknown as Electron.IpcMainInvokeEvent,
      'https://a.test/frame',
    );

    expect(sender.insertCSS.called).to.be.false;
    expect(sender.executeJavaScript.called).to.be.false;
    expect(subFrame.executeJavaScript.calledOnce).to.be.true;
    expect(subFrame.executeJavaScript.firstCall.args[0]).to.include(
      'location.hostname === "a.test"',
    );
  });

  it('skips destroyed, detached, or navigated frames', async () => {
    const blocker = createBlocker();
    const sender = {
      isDestroyed: sinon.stub().returns(false),
      insertCSS: sinon.stub().resolves(''),
      executeJavaScript: sinon.stub().resolves(),
    };
    const navigatedFrame = {
      isDestroyed: sinon.stub().returns(false),
      detached: false,
      url: 'https://other.test/',
      parent: null,
      executeJavaScript: sinon.stub().resolves(),
    };
    const detachedFrame = {
      isDestroyed: sinon.stub().returns(false),
      detached: true,
      url: 'https://a.test/',
      parent: null,
      executeJavaScript: sinon.stub().resolves(),
    };

    await blocker.onInjectCosmeticFilters(
      { sender, senderFrame: navigatedFrame } as unknown as Electron.IpcMainInvokeEvent,
      'https://a.test/',
    );
    await blocker.onInjectCosmeticFilters(
      { sender, senderFrame: detachedFrame } as unknown as Electron.IpcMainInvokeEvent,
      'https://a.test/',
    );
    await blocker.onInjectCosmeticFilters(
      { sender, senderFrame: null } as unknown as Electron.IpcMainInvokeEvent,
      'https://a.test/',
    );

    expect(sender.insertCSS.called).to.be.false;
    expect(navigatedFrame.executeJavaScript.called).to.be.false;
    expect(detachedFrame.executeJavaScript.called).to.be.false;
  });

  it('catches async rejections from insertCSS and executeJavaScript', async () => {
    const blocker = createBlocker();
    const errorStub = sinon.stub(console, 'error');
    const unhandled: unknown[] = [];
    const onUnhandled = (err: unknown) => unhandled.push(err);
    process.on('unhandledRejection', onUnhandled);

    try {
      const sender = {
        isDestroyed: sinon.stub().returns(false),
        insertCSS: sinon.stub().rejects(new Error('css failed')),
        executeJavaScript: sinon.stub().resolves(),
      };
      const mainFrame = {
        isDestroyed: sinon.stub().returns(false),
        detached: false,
        url: 'https://a.test/',
        parent: null,
        executeJavaScript: sinon.stub().rejects(new Error('script failed')),
      };

      await blocker.onInjectCosmeticFilters(
        { sender, senderFrame: mainFrame } as unknown as Electron.IpcMainInvokeEvent,
        'https://a.test/',
      );
      await new Promise((r) => setTimeout(r, 20));

      expect(unhandled).to.eql([]);
      expect(sender.insertCSS.calledOnce).to.be.true;
      expect(mainFrame.executeJavaScript.calledOnce).to.be.true;
      expect(errorStub.calledTwice).to.be.true;
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });
});
